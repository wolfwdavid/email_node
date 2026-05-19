import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';

// Provide env to $env/dynamic/private BEFORE any module under test is imported.
// SvelteKit's loadEnv snapshot is empty during Vitest; vi.mock is the seam.
const TEST_KEY = randomBytes(32).toString('base64');
vi.mock('$env/dynamic/private', () => ({
	env: {
		TOKEN_ENCRYPTION_KEY: TEST_KEY,
		GOOGLE_OAUTH_CLIENT_ID: 'test-client-id',
		GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
		OAUTH_REDIRECT_URI: 'http://localhost:5173/api/auth/callback'
	}
}));

beforeAll(() => {
	process.env.TOKEN_ENCRYPTION_KEY = TEST_KEY;
	process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id';
	process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret';
	process.env.OAUTH_REDIRECT_URI = 'http://localhost:5173/api/auth/callback';
});

// Mock googleapis — count OAuth2Client constructions and never make network calls.
let oauth2ClientConstructions = 0;
vi.mock('googleapis', () => {
	class FakeOAuth2 {
		credentials: Record<string, unknown> = {};
		constructor() {
			oauth2ClientConstructions += 1;
		}
		setCredentials(c: Record<string, unknown>) {
			this.credentials = c;
		}
		on(_event: string, _cb: unknown) {
			/* noop */
		}
	}
	return {
		google: {
			auth: { OAuth2: FakeOAuth2 },
			gmail: vi.fn().mockReturnValue({ users: { threads: { list: vi.fn(), get: vi.fn() } } })
		}
	};
});

// Mock the TokenStore — returns a known record for u@example.com, null otherwise.
const fakeRecord = {
	refreshToken: 'fake-refresh',
	accountEmail: 'u@example.com',
	grantedScopes: ['https://www.googleapis.com/auth/gmail.modify'],
	createdAt: 0,
	lastRefreshedAt: 0,
	privacyAcceptedAt: 0
};
vi.mock('$lib/server/token-store', () => ({
	getTokenStore: async () => ({
		load: vi
			.fn()
			.mockImplementation(async (email: string) =>
				email === fakeRecord.accountEmail ? fakeRecord : null
			),
		save: vi.fn(),
		clear: vi.fn()
	})
}));

beforeEach(() => {
	oauth2ClientConstructions = 0;
});

describe('gmailClientFor: single-flight + lifecycle', () => {
	it('returns a Gmail client for a known account', async () => {
		const { gmailClientFor } = await import('./client');
		const client = await gmailClientFor('u@example.com');
		expect(client).toBeTruthy();
	});

	it('rejects for an unknown account', async () => {
		const { gmailClientFor } = await import('./client');
		await expect(gmailClientFor('nobody@example.com')).rejects.toThrow(/no_token_record/);
	});

	it('handles parallel calls without crashing (single-flight map exists)', async () => {
		const { gmailClientFor, inflightRefresh } = await import('./client');
		const before = oauth2ClientConstructions;
		const [a, b, c] = await Promise.all([
			gmailClientFor('u@example.com'),
			gmailClientFor('u@example.com'),
			gmailClientFor('u@example.com')
		]);
		expect(a).toBeTruthy();
		expect(b).toBeTruthy();
		expect(c).toBeTruthy();
		// Each call builds its own OAuth2Client (we share refresh state via the inflightRefresh
		// map + accessCache, not by sharing client instances). Constructions delta should
		// equal the number of parallel calls.
		expect(oauth2ClientConstructions - before).toBe(3);
		// After all settle, no leftover entries in the inflight map.
		expect(inflightRefresh.has('u@example.com')).toBe(false);
	});
});
