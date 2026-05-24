import { google } from 'googleapis';
import type { gmail_v1 } from 'googleapis';
import { getTokenStore, type TokenRecord } from '$lib/server/token-store';
import { makeOAuth2Client } from '$lib/server/oauth/client';

export class InvalidGrantError extends Error {
	constructor(message = 'invalid_grant') {
		super(message);
		this.name = 'InvalidGrantError';
	}
}

interface CachedAccess {
	accessToken: string;
	expiresAt: number;
}
const accessCache = new Map<string, CachedAccess>(); // D-03 — process-memory
export const inflightRefresh = new Map<string, Promise<void>>(); // exported for tests

export async function gmailClientFor(accountEmail: string): Promise<gmail_v1.Gmail> {
	const store = await getTokenStore();
	const record = await store.load(accountEmail);
	if (!record) throw new Error('no_token_record');

	// Single-flight: if a refresh is in flight for this account, wait for it.
	const pending = inflightRefresh.get(accountEmail);
	if (pending) await pending;

	const oauth2Client = makeOAuth2Client();
	const cached = accessCache.get(accountEmail);
	oauth2Client.setCredentials({
		refresh_token: record.refreshToken,
		access_token: cached?.accessToken,
		expiry_date: cached?.expiresAt
	});

	// Persist rotated tokens back to TokenStore + cache.
	oauth2Client.on('tokens', (tokens) => {
		if (tokens.access_token && tokens.expiry_date) {
			accessCache.set(accountEmail, {
				accessToken: tokens.access_token,
				expiresAt: tokens.expiry_date
			});
		}
		if (tokens.refresh_token && tokens.refresh_token !== record.refreshToken) {
			// Rotated refresh_token — persist asynchronously; ignore the promise.
			const updated: TokenRecord = {
				...record,
				refreshToken: tokens.refresh_token,
				lastRefreshedAt: Date.now()
			};
			void store.save(updated);
		}
	});

	return google.gmail({ version: 'v1', auth: oauth2Client });
}

/**
 * Returns a fresh OAuth2 access token for the connected account.
 * Used by the multipart batch client which talks to /batch/gmail/v1 directly
 * (the googleapis SDK does not expose a generic multipart wrapper).
 *
 * Honors the in-flight refresh single-flight pattern from gmailClientFor:
 * if a refresh is currently in flight for this account, await it before
 * fetching a token.
 *
 * Caches access tokens through the same accessCache used by gmailClientFor,
 * via the 'tokens' event the OAuth2 client emits on getAccessToken().
 */
export async function getAccessTokenFor(accountEmail: string): Promise<string> {
	const store = await getTokenStore();
	const record = await store.load(accountEmail);
	if (!record) throw new Error('no_token_record');

	const pending = inflightRefresh.get(accountEmail);
	if (pending) await pending;

	const oauth2Client = makeOAuth2Client();
	const cached = accessCache.get(accountEmail);
	oauth2Client.setCredentials({
		refresh_token: record.refreshToken,
		access_token: cached?.accessToken,
		expiry_date: cached?.expiresAt
	});
	oauth2Client.on('tokens', (tokens) => {
		if (tokens.access_token && tokens.expiry_date) {
			accessCache.set(accountEmail, {
				accessToken: tokens.access_token,
				expiresAt: tokens.expiry_date
			});
		}
		if (tokens.refresh_token && tokens.refresh_token !== record.refreshToken) {
			const updated: TokenRecord = {
				...record,
				refreshToken: tokens.refresh_token,
				lastRefreshedAt: Date.now()
			};
			void store.save(updated);
		}
	});

	const { token } = await oauth2Client.getAccessToken();
	if (!token) throw new Error('no_access_token');
	return token;
}

/**
 * Wrap any Gmail-backed call to translate `invalid_grant` errors into
 * a typed exception that route handlers can catch to issue /reconnect.
 */
export async function withInvalidGrantRecovery<T>(
	accountEmail: string,
	fn: () => Promise<T>
): Promise<T> {
	try {
		return await fn();
	} catch (err: unknown) {
		const message = err instanceof Error ? err.message : '';
		const errAny = err as { response?: { data?: { error?: string } } };
		const isInvalidGrant =
			errAny?.response?.data?.error === 'invalid_grant' || message.includes('invalid_grant');
		if (isInvalidGrant) {
			const store = await getTokenStore();
			await store.clear(accountEmail);
			accessCache.delete(accountEmail);
			throw new InvalidGrantError();
		}
		throw err;
	}
}
