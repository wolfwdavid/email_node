// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { db } from './schema';
import { appendError } from './errors';

beforeEach(async () => {
	await db.errors.clear();
});

describe('appendError — META-04 rolling 100-entry buffer', () => {
	it('caps the buffer at 100 entries and evicts the oldest by ts', async () => {
		// Insert 101 errors with monotonically-increasing ts.
		for (let i = 0; i < 101; i++) {
			await appendError({
				ts: 1000 + i,
				severity: 'warn',
				kind: 'backoff',
				message: `e${i}`,
				context: { delayMs: i }
			});
		}
		expect(await db.errors.count()).toBe(100);
		// The oldest (ts=1000, "e0") must be the evicted one.
		const remaining = await db.errors.orderBy('ts').toArray();
		expect(remaining[0].ts).toBe(1001);
		expect(remaining[remaining.length - 1].ts).toBe(1100);
	});

	it('produces unique ids for back-to-back appends', async () => {
		await appendError({ ts: 1, severity: 'warn', kind: 'backoff', message: 'a', context: {} });
		await appendError({ ts: 2, severity: 'warn', kind: 'backoff', message: 'b', context: {} });
		const all = await db.errors.toArray();
		expect(new Set(all.map((e) => e.id)).size).toBe(2);
	});
});
