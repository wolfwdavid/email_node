import { db, type ErrorRow } from './schema';

/**
 * Append an error row and prune the buffer to 100 entries.
 *
 * Transactional: write + prune happen in one rw transaction so the
 * buffer is never observed at >100 between observers.
 *
 * id format: `${Date.now()}-${rand6}` per D-18 (ULID alternative also valid;
 * ULID would require an extra dep — keep this simple).
 */
export async function appendError(row: Omit<ErrorRow, 'id'>): Promise<void> {
	const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	await db.transaction('rw', db.errors, async () => {
		await db.errors.put({ id, ...row });
		const count = await db.errors.count();
		if (count > 100) {
			// Evict oldest. orderBy('ts') is O(log n) via IDB index — not a full scan.
			const oldest = await db.errors.orderBy('ts').first();
			if (oldest) await db.errors.delete(oldest.id);
		}
	});
}
