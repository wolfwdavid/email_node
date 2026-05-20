// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import 'fake-indexeddb/auto';
import { db, type MessageRow } from './schema';

function makeRow(overrides: Partial<MessageRow> = {}): MessageRow {
	return {
		threadId: 't1',
		messageId: 'm1',
		senderDomain: 'stripe.com',
		senderDisplayName: 'Stripe',
		subject: 'Receipt',
		snippet: 'snippet',
		internalDate: 1_700_000_000_000,
		labelIds: ['INBOX'],
		isRead: true,
		isStarred: false,
		...overrides
	};
}

beforeEach(async () => {
	await db.messages.clear();
	await db.syncState.clear();
	await db.errors.clear();
});

afterEach(async () => {
	await db.messages.clear();
});

describe('messages table — SYNC-04', () => {
	it('bulkPut is idempotent (no duplicates on re-insert)', async () => {
		const row = makeRow();
		await db.messages.bulkPut([row, row]);
		expect(await db.messages.count()).toBe(1);
	});

	it('bulkPut upsert overwrites fields for an existing threadId', async () => {
		await db.messages.bulkPut([makeRow({ labelIds: ['UNREAD'] })]);
		await db.messages.bulkPut([makeRow({ labelIds: [] })]);
		const r = await db.messages.get('t1');
		expect(r?.labelIds).toEqual([]);
		expect(await db.messages.count()).toBe(1);
	});

	it('compound index returns domain-scoped rows in date-desc order', async () => {
		await db.messages.bulkPut([
			makeRow({ threadId: 's1', senderDomain: 'stripe.com', internalDate: 100 }),
			makeRow({ threadId: 's2', senderDomain: 'stripe.com', internalDate: 200 }),
			makeRow({ threadId: 's3', senderDomain: 'stripe.com', internalDate: 300 }),
			makeRow({ threadId: 'g1', senderDomain: 'github.com', internalDate: 150 }),
			makeRow({ threadId: 'g2', senderDomain: 'github.com', internalDate: 250 })
		]);
		const stripeRows = await db.messages
			.where('[senderDomain+internalDate]')
			.between(['stripe.com', -Infinity], ['stripe.com', Infinity])
			.reverse()
			.toArray();
		expect(stripeRows.map((r) => r.internalDate)).toEqual([300, 200, 100]);
		expect(stripeRows.every((r) => r.senderDomain === 'stripe.com')).toBe(true);
	});
});

describe('syncState table — singleton id=1', () => {
	it('persists and round-trips a singleton row', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'idle',
			historyId: null,
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		const row = await db.syncState.get(1);
		expect(row?.phase).toBe('idle');
	});
});

describe('schema version', () => {
	it('starts at version 1', () => {
		expect(db.verno).toBe(1);
	});
});
