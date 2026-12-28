import { describe, it, expect, vi, afterEach } from 'vitest';

// vi.mock factories are hoisted above imports — build the key inside vi.hoisted.
const { TEST_KEY } = vi.hoisted(() => ({
	TEST_KEY: Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))).toString(
		'base64'
	)
}));
vi.mock('$env/dynamic/private', () => ({ env: { TOKEN_ENCRYPTION_KEY: TEST_KEY } }));
// Production mode: the dev/E2E `e2e_account` bypass must stay off.
vi.mock('$app/environment', () => ({ dev: false }));
vi.mock('$lib/server/token-store', () => ({ initTokenStore: vi.fn() }));

import { handle } from './hooks.server';
import { seal, sealSession, SESSION_MAX_AGE_S } from '$lib/server/crypto';

/** Run the handle hook with the given cookies; return the resulting locals.accountEmail. */
async function accountFor(cookies: Record<string, string>) {
	const event = {
		cookies: { get: (name: string) => cookies[name] },
		locals: {} as App.Locals
	};
	await handle({ event, resolve: async () => new Response() } as never);
	return event.locals.accountEmail;
}

afterEach(() => {
	vi.useRealTimers();
});

describe('handle — session_account cookie', () => {
	it('rejects a forged cookie holding a raw account email', async () => {
		expect(await accountFor({ session_account: 'victim@example.com' })).toBeNull();
	});

	it('rejects a tampered cookie', async () => {
		const [iv, tag, ct] = sealSession('u@x.com').split('.');
		const ctBuf = Buffer.from(ct, 'base64');
		ctBuf[0] = ctBuf[0] ^ 0xff; // flip a byte
		const tampered = `${iv}.${tag}.${ctBuf.toString('base64')}`;
		expect(await accountFor({ session_account: tampered })).toBeNull();
	});

	it('rejects a sealed value that is not a session (e.g. a stored token record)', async () => {
		const record = seal(JSON.stringify({ accountEmail: 'u@x.com', refreshToken: 'r' }));
		expect(await accountFor({ session_account: record })).toBeNull();
	});

	it('accepts a valid sealed cookie', async () => {
		expect(await accountFor({ session_account: sealSession('u@x.com') })).toBe('u@x.com');
	});

	it('rejects a sealed cookie past its expiry', async () => {
		const cookie = sealSession('u@x.com');
		vi.useFakeTimers();
		vi.setSystemTime(Date.now() + SESSION_MAX_AGE_S * 1000 + 1000);
		expect(await accountFor({ session_account: cookie })).toBeNull();
	});

	it('leaves accountEmail null when no cookie is sent', async () => {
		expect(await accountFor({})).toBeNull();
	});

	it('ignores the e2e_account bypass cookie outside dev', async () => {
		expect(await accountFor({ e2e_account: 'demo@example.com' })).toBeNull();
	});
});
