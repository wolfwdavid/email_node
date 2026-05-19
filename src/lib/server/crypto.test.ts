import { describe, it, expect, vi, beforeAll } from 'vitest';
import { randomBytes } from 'node:crypto';

// Mock $env/dynamic/private with a 32-byte AES key BEFORE crypto.ts is imported.
// SvelteKit's $env/dynamic/private snapshot in Vitest mode is empty by default
// because Vite's loadEnv() reads from .env files at config time — process.env
// mutations in beforeAll won't be picked up. vi.mock is the correct seam.
const TEST_KEY = randomBytes(32).toString('base64');
vi.mock('$env/dynamic/private', () => ({
	env: { TOKEN_ENCRYPTION_KEY: TEST_KEY }
}));

beforeAll(() => {
	// Defensive — keep process.env in sync too for any code path that reads it directly.
	process.env.TOKEN_ENCRYPTION_KEY = TEST_KEY;
});

describe('crypto: seal/unseal', () => {
	it('round-trips an empty string', async () => {
		const { seal, unseal } = await import('./crypto');
		expect(unseal(seal(''))).toBe('');
	});

	it('round-trips ASCII', async () => {
		const { seal, unseal } = await import('./crypto');
		expect(unseal(seal('hello world'))).toBe('hello world');
	});

	it('round-trips a 1 KB random string', async () => {
		const { seal, unseal } = await import('./crypto');
		const plaintext = randomBytes(1024).toString('base64');
		expect(unseal(seal(plaintext))).toBe(plaintext);
	});

	it('round-trips JSON with quotes and newlines', async () => {
		const { seal, unseal } = await import('./crypto');
		const plaintext = JSON.stringify({
			refreshToken: '1//abc"def\nghi',
			accountEmail: 'u@x.com'
		});
		expect(unseal(seal(plaintext))).toBe(plaintext);
	});

	it('produces different ciphertext on repeated calls (random IV)', async () => {
		const { seal, unseal } = await import('./crypto');
		const a = seal('same');
		const b = seal('same');
		expect(a).not.toBe(b);
		expect(unseal(a)).toBe('same');
		expect(unseal(b)).toBe('same');
	});

	it('throws on malformed payload', async () => {
		const { unseal } = await import('./crypto');
		expect(() => unseal('not.a.valid.payload')).toThrow();
		expect(() => unseal('just-one-part')).toThrow();
		expect(() => unseal('')).toThrow();
	});

	it('throws when the ciphertext is tampered', async () => {
		const { seal, unseal } = await import('./crypto');
		const sealed = seal('original');
		const parts = sealed.split('.');
		const iv = parts[0];
		const tag = parts[1];
		const ct = parts[2];
		const ctBuf = Buffer.from(ct, 'base64');
		ctBuf[0] = ctBuf[0] ^ 0xff; // flip a byte
		const tampered = `${iv}.${tag}.${ctBuf.toString('base64')}`;
		expect(() => unseal(tampered)).toThrow();
	});

	it('throws when the auth tag is tampered', async () => {
		const { seal, unseal } = await import('./crypto');
		const sealed = seal('original');
		const parts = sealed.split('.');
		const iv = parts[0];
		const tag = parts[1];
		const ct = parts[2];
		const tagBuf = Buffer.from(tag, 'base64');
		tagBuf[0] = tagBuf[0] ^ 0xff;
		const tampered = `${iv}.${tagBuf.toString('base64')}.${ct}`;
		expect(() => unseal(tampered)).toThrow();
	});
});
