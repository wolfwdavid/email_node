import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { seal, unseal } from '$lib/server/crypto';
import type { TokenRecord } from './index';

export interface TokenStore {
	load(accountEmail: string): Promise<TokenRecord | null>;
	save(record: TokenRecord): Promise<void>;
	clear(accountEmail: string): Promise<void>;
}

const STORE_PATH = './.data/token-store.json';

type FileShape = Record<string, string>; // accountEmail -> sealed JSON

export class FileTokenStore implements TokenStore {
	async ensureReady(): Promise<void> {
		await fs.mkdir(dirname(STORE_PATH), { recursive: true });
		try {
			await fs.access(STORE_PATH);
		} catch {
			await fs.writeFile(STORE_PATH, '{}', 'utf8');
		}
	}

	private async readAll(): Promise<FileShape> {
		try {
			const raw = await fs.readFile(STORE_PATH, 'utf8');
			return JSON.parse(raw) as FileShape;
		} catch {
			return {};
		}
	}

	private async writeAll(data: FileShape): Promise<void> {
		const tmp = STORE_PATH + '.tmp';
		await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
		await fs.rename(tmp, STORE_PATH); // atomic-ish replace
	}

	async load(accountEmail: string): Promise<TokenRecord | null> {
		const all = await this.readAll();
		const sealed = all[accountEmail];
		if (!sealed) return null;
		try {
			return JSON.parse(unseal(sealed)) as TokenRecord;
		} catch {
			return null; // tampered or stale
		}
	}

	async save(record: TokenRecord): Promise<void> {
		const all = await this.readAll();
		all[record.accountEmail] = seal(JSON.stringify(record));
		await this.writeAll(all);
	}

	async clear(accountEmail: string): Promise<void> {
		const all = await this.readAll();
		delete all[accountEmail];
		await this.writeAll(all);
	}
}
