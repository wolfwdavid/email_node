import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { makeOAuth2Client } from '$lib/server/oauth/client';
import { getTokenStore } from '$lib/server/token-store';
import { unsealSession } from '$lib/server/crypto';

export const POST: RequestHandler = async ({ cookies }) => {
	const accountEmail = unsealSession(cookies.get('session_account'));
	if (accountEmail) {
		const store = await getTokenStore();
		const record = await store.load(accountEmail);
		if (record) {
			const oauth2Client = makeOAuth2Client();
			try {
				// Pass the stored refresh_token directly. Do NOT use the credentials-clearing
				// helper — it tries to refresh an expired access token first and fails.
				// See googleapis/google-auth-library-nodejs#1175.
				await oauth2Client.revokeToken(record.refreshToken);
			} catch {
				// Idempotent — if Google says "already revoked", that's the desired end state.
			}
			await store.clear(accountEmail);
		}
	}
	cookies.delete('session_account', { path: '/' });
	throw redirect(303, '/');
};
