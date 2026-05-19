import { describe, it, expect, vi, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';

beforeAll(() => {
	process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
	process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id';
	process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret';
	process.env.OAUTH_REDIRECT_URI = 'http://localhost:5173/api/auth/callback';
});

// Mock googleapis so generateAuthUrl returns a deterministic string we can assert.
vi.mock('googleapis', () => {
	class FakeOAuth2 {
		generateAuthUrl(opts: Record<string, unknown>) {
			const params = new URLSearchParams();
			for (const [k, v] of Object.entries(opts)) {
				if (Array.isArray(v)) params.set(k, v.join(' '));
				else if (v !== undefined && v !== null) params.set(k, String(v));
			}
			return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
		}
	}
	return {
		google: { auth: { OAuth2: FakeOAuth2 } },
		Auth: { CodeChallengeMethod: { S256: 'S256' } }
	};
});

// Mock $app/environment so `dev` resolves true (test runs without SvelteKit dev bootstrap).
vi.mock('$app/environment', () => ({ dev: true }));

// Mock $env/dynamic/private — assertEnv() inside our handler chain reads from this.
vi.mock('$env/dynamic/private', () => ({
	env: {
		GOOGLE_OAUTH_CLIENT_ID: 'test-client-id',
		GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
		OAUTH_REDIRECT_URI: 'http://localhost:5173/api/auth/callback',
		TOKEN_ENCRYPTION_KEY: process.env.TOKEN_ENCRYPTION_KEY
	}
}));

/**
 * Build a minimal RequestEvent-like object for the handler under test.
 * Tracks cookies.set/.delete calls so we can assert on them.
 */
function makeEvent(opts: { privacyAcceptedThisFlow: boolean }) {
	const setCalls: Array<{ name: string; value: string; opts: Record<string, unknown> }> = [];
	const deleteCalls: Array<{ name: string; opts: Record<string, unknown> }> = [];
	return {
		cookies: {
			set: (name: string, value: string, o: Record<string, unknown>) =>
				setCalls.push({ name, value, opts: o }),
			delete: (name: string, o: Record<string, unknown>) => deleteCalls.push({ name, opts: o }),
			get: () => undefined
		},
		locals: {
			accountEmail: null,
			privacyAcceptedThisFlow: opts.privacyAcceptedThisFlow
		},
		setCalls,
		deleteCalls
	};
}

/**
 * Call the GET handler. SvelteKit's `redirect(...)` throws an object with
 * status + location; we catch and inspect.
 */
async function callHandler(event: ReturnType<typeof makeEvent>) {
	const { GET } = await import('./+server');
	try {
		await GET(event as never);
		return { redirected: false } as const;
	} catch (e: unknown) {
		const err = e as { status?: number; location?: string };
		if (err.status && err.location) {
			return { redirected: true, status: err.status, location: err.location } as const;
		}
		throw e;
	}
}

describe('GET /api/auth/start — server-side privacy gate (Pitfall 8)', () => {
	it('redirects to /?need_privacy=1 when privacyAcceptedThisFlow is false', async () => {
		const event = makeEvent({ privacyAcceptedThisFlow: false });
		const result = await callHandler(event);
		expect(result.redirected).toBe(true);
		if (result.redirected) {
			expect(result.status).toBe(303);
			expect(result.location).toBe('/?need_privacy=1');
		}
		// No PKCE cookies set on the rejection path.
		expect(event.setCalls.find((c) => c.name === 'oauth_pkce_verifier')).toBeUndefined();
		expect(event.setCalls.find((c) => c.name === 'oauth_state')).toBeUndefined();
	});

	it('redirects to Google authorize URL when privacyAcceptedThisFlow is true', async () => {
		const event = makeEvent({ privacyAcceptedThisFlow: true });
		const result = await callHandler(event);
		expect(result.redirected).toBe(true);
		if (result.redirected) {
			expect(result.status).toBe(302);
			expect(result.location).toContain('accounts.google.com');
			expect(result.location).toContain('code_challenge=');
			expect(result.location).toContain('code_challenge_method=S256');
			expect(result.location).toContain('access_type=offline');
			expect(result.location).toContain('prompt=consent');
			expect(result.location).toContain('scope=');
		}
	});

	it('sets PKCE + state cookies with HttpOnly + sameSite=lax on accepted flow', async () => {
		const event = makeEvent({ privacyAcceptedThisFlow: true });
		await callHandler(event);
		const verifier = event.setCalls.find((c) => c.name === 'oauth_pkce_verifier');
		const state = event.setCalls.find((c) => c.name === 'oauth_state');
		expect(verifier).toBeDefined();
		expect(state).toBeDefined();
		expect(verifier?.opts.httpOnly).toBe(true);
		expect(verifier?.opts.sameSite).toBe('lax');
		expect(verifier?.opts.path).toBe('/api/auth/callback');
		expect(state?.opts.httpOnly).toBe(true);
		expect(state?.opts.sameSite).toBe('lax');
	});

	it('deletes the single-use privacy_accepted_flow cookie after consuming it', async () => {
		const event = makeEvent({ privacyAcceptedThisFlow: true });
		await callHandler(event);
		const del = event.deleteCalls.find((c) => c.name === 'privacy_accepted_flow');
		expect(del).toBeDefined();
		expect(del?.opts.path).toBe('/');
	});

	it('does NOT use prompt=select_account or prompt=none (Anti-Patterns)', async () => {
		const event = makeEvent({ privacyAcceptedThisFlow: true });
		const result = await callHandler(event);
		if (result.redirected) {
			expect(result.location).not.toContain('prompt=select_account');
			expect(result.location).not.toContain('prompt=none');
		}
	});
});
