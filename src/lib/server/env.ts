import { env } from '$env/dynamic/private';

export interface AppEnv {
	GOOGLE_OAUTH_CLIENT_ID: string;
	GOOGLE_OAUTH_CLIENT_SECRET: string;
	OAUTH_REDIRECT_URI: string;
	TOKEN_ENCRYPTION_KEY: string;
	KV_REST_API_URL: string | undefined;
	KV_REST_API_TOKEN: string | undefined;
}

const REQUIRED_AT_BOOT = [
	'GOOGLE_OAUTH_CLIENT_ID',
	'GOOGLE_OAUTH_CLIENT_SECRET',
	'OAUTH_REDIRECT_URI',
	'TOKEN_ENCRYPTION_KEY'
] as const;

export function assertEnv(): AppEnv {
	const missing = REQUIRED_AT_BOOT.filter((k) => !env[k]);
	if (missing.length > 0) {
		throw new Error(`[boot] Missing required env: ${missing.join(', ')}`);
	}

	// TOKEN_ENCRYPTION_KEY must base64-decode to exactly 32 bytes (AES-256 key).
	const keyBytes = Buffer.from(env.TOKEN_ENCRYPTION_KEY!, 'base64');
	if (keyBytes.length !== 32) {
		throw new Error(
			`[boot] TOKEN_ENCRYPTION_KEY must be base64 of exactly 32 bytes; got ${keyBytes.length}`
		);
	}

	return {
		GOOGLE_OAUTH_CLIENT_ID: env.GOOGLE_OAUTH_CLIENT_ID!,
		GOOGLE_OAUTH_CLIENT_SECRET: env.GOOGLE_OAUTH_CLIENT_SECRET!,
		OAUTH_REDIRECT_URI: env.OAUTH_REDIRECT_URI!,
		TOKEN_ENCRYPTION_KEY: env.TOKEN_ENCRYPTION_KEY!,
		KV_REST_API_URL: env.KV_REST_API_URL,
		KV_REST_API_TOKEN: env.KV_REST_API_TOKEN
	};
}

export function getEnv(): AppEnv {
	// Cheap accessor for handlers — assumes assertEnv() already ran in init().
	return {
		GOOGLE_OAUTH_CLIENT_ID: env.GOOGLE_OAUTH_CLIENT_ID!,
		GOOGLE_OAUTH_CLIENT_SECRET: env.GOOGLE_OAUTH_CLIENT_SECRET!,
		OAUTH_REDIRECT_URI: env.OAUTH_REDIRECT_URI!,
		TOKEN_ENCRYPTION_KEY: env.TOKEN_ENCRYPTION_KEY!,
		KV_REST_API_URL: env.KV_REST_API_URL,
		KV_REST_API_TOKEN: env.KV_REST_API_TOKEN
	};
}
