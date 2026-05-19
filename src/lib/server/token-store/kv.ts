import { kv } from '@vercel/kv';
import { seal, unseal } from '$lib/server/crypto';
import type { TokenStore } from './file';
import type { TokenRecord } from './index';

const KEY_PREFIX = 'token:';

export class KvTokenStore implements TokenStore {
	async load(accountEmail: string): Promise<TokenRecord | null> {
		const sealed = await kv.get<string>(KEY_PREFIX + accountEmail);
		if (!sealed) return null;
		try {
			return JSON.parse(unseal(sealed)) as TokenRecord;
		} catch {
			return null;
		}
	}

	async save(record: TokenRecord): Promise<void> {
		await kv.set(KEY_PREFIX + record.accountEmail, seal(JSON.stringify(record)));
	}

	async clear(accountEmail: string): Promise<void> {
		await kv.del(KEY_PREFIX + accountEmail);
	}
}
