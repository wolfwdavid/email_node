import { getEnv } from '$lib/server/env';
import type { TokenStore, FileTokenStore } from './file';
export type { TokenStore } from './file';

export interface TokenRecord {
	refreshToken: string;
	accountEmail: string;
	grantedScopes: string[];
	createdAt: number;
	lastRefreshedAt: number;
	privacyAcceptedAt: number;
}

let _store: TokenStore | null = null;

export async function initTokenStore(): Promise<void> {
	const env = getEnv();
	if (env.KV_REST_API_URL && env.KV_REST_API_TOKEN) {
		const { KvTokenStore } = await import('./kv');
		_store = new KvTokenStore();
	} else {
		const { FileTokenStore } = await import('./file');
		const fileStore: FileTokenStore = new FileTokenStore();
		await fileStore.ensureReady();
		_store = fileStore;
	}
}

export async function getTokenStore(): Promise<TokenStore> {
	if (!_store) {
		// Defensive: init() should have run, but tests may import directly.
		await initTokenStore();
	}
	return _store!;
}
