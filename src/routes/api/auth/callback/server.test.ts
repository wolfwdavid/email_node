import { describe, it, expect, vi } from 'vitest';

const { TEST_KEY } = vi.hoisted(() => ({
	TEST_KEY: Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))).toString(
		'base64'
	)
}));
vi.mock('$env/dynamic/private', () => ({ env: { TOKEN_ENCRYPTION_KEY: TEST_KEY } }));
vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('googleapis', () => ({
	google: {
		oauth2: () => ({ userinfo: { get: async () => ({ data: { email: 'u@x.com' } }) } })
	}
}));
vi.mock('$lib/server/oauth/client', () => ({
	makeOAuth2Client: () => ({
		getToken: async () => ({ tokens: { refresh_token: 'r', scope: 'a b' } }),
		setCredentials: () => {}
	})
}));
vi.mock('$lib/server/token-store', () => ({
	getTokenStore: async () => ({ save: async () => {} })
}));

import { GET } from './+server';
import { unsealSession } from '$lib/server/crypto';

describe('GET /api/auth/callback — session cookie', () => {
	it('sets a sealed session cookie, never the raw account email', async () => {
		const setCalls: Array<{ name: string; value: string; opts: Record<string, unknown> }> = [];
		const event = {
			url: new URL('http://localhost/api/auth/callback?code=c&state=s'),
			cookies: {
				get: (name: string) => ({ oauth_state: 's', oauth_pkce_verifier: 'v' })[name],
				set: (name: string, value: string, opts: Record<string, unknown>) =>
					setCalls.push({ name, value, opts }),
				delete: () => {}
			}
		};
		await expect(GET(event as never)).rejects.toMatchObject({
			status: 303,
			location: '/universe'
		});

		const session = setCalls.find((c) => c.name === 'session_account');
		expect(session).toBeDefined();
		expect(session?.value).not.toContain('u@x.com');
		expect(unsealSession(session?.value)).toBe('u@x.com');
		expect(session?.opts.httpOnly).toBe(true);
		expect(session?.opts.secure).toBe(true);
		expect(session?.opts.sameSite).toBe('lax');
		expect(session?.opts.path).toBe('/');
	});
});
