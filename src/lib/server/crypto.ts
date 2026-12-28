import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '$env/dynamic/private';

function getKey(): Buffer {
	// Lazy-resolved so tests can set env before first call.
	const key = Buffer.from(env.TOKEN_ENCRYPTION_KEY ?? '', 'base64');
	if (key.length !== 32) {
		throw new Error(
			`crypto: TOKEN_ENCRYPTION_KEY must be 32 base64-decoded bytes; got ${key.length}`
		);
	}
	return key;
}

export function seal(plaintext: string): string {
	const iv = randomBytes(12); // GCM standard 96-bit IV
	const cipher = createCipheriv('aes-256-gcm', getKey(), iv);
	const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}`;
}

export function unseal(payload: string): string {
	const parts = payload.split('.');
	if (parts.length !== 3) throw new Error('unseal: malformed payload (expected 3 parts)');
	const [ivB64, tagB64, ctB64] = parts;
	// iv and tag MUST be non-empty (a valid GCM seal always emits 12-byte iv + 16-byte tag).
	// ctB64 MAY be the empty string — seal('') legitimately produces zero-length ciphertext.
	if (!ivB64 || !tagB64) throw new Error('unseal: malformed payload (empty iv or tag)');
	const iv = Buffer.from(ivB64, 'base64');
	const tag = Buffer.from(tagB64, 'base64');
	const ct = Buffer.from(ctB64, 'base64');
	const decipher = createDecipheriv('aes-256-gcm', getKey(), iv);
	decipher.setAuthTag(tag);
	return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}

export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30; // 30 days

/** Session cookie value: the account email + expiry, authenticated by the GCM tag. */
export function sealSession(accountEmail: string): string {
	return seal(
		JSON.stringify({ session: accountEmail, exp: Date.now() + SESSION_MAX_AGE_S * 1000 })
	);
}

/** Returns the account email, or null for anything not sealed by sealSession or expired. */
export function unsealSession(cookie: string | undefined): string | null {
	if (!cookie) return null;
	try {
		const { session, exp } = JSON.parse(unseal(cookie));
		const valid = typeof session === 'string' && session && typeof exp === 'number';
		return valid && exp > Date.now() ? session : null;
	} catch {
		return null;
	}
}
