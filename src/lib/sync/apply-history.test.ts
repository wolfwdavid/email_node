// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { db, type MessageRow } from '$lib/db/schema';
import { applyHistoryDeltas } from './apply-history';

function makeRow(o: Partial<MessageRow> = {}): MessageRow {
	return {
		threadId: 't1',
		messageId: 'm1',
		senderDomain: 'a.com',
		senderDisplayName: 'A',
		subject: 's',
		snippet: '',
		internalDate: 0,
		labelIds: ['INBOX'],
		isRead: true,
		isStarred: false,
		...o
	};
}

beforeEach(async () => {
	await db.messages.clear();
});

describe('applyHistoryDeltas — SYNC-02 deltas', () => {
	it('labelsAdded UNREAD flips isRead to false', async () => {
		await db.messages.put(makeRow({ threadId: 't1', labelIds: ['INBOX'], isRead: true }));
		await applyHistoryDeltas({
			historyId: '2000000',
			history: [
				{
					labelsAdded: [{ message: { id: 'm1', threadId: 't1' }, labelIds: ['UNREAD'] }]
				}
			]
		});
		const row = await db.messages.get('t1');
		expect(row?.labelIds).toContain('UNREAD');
		expect(row?.isRead).toBe(false);
	});

	it('labelsAdded STARRED flips isStarred to true', async () => {
		await db.messages.put(makeRow({ threadId: 't1' }));
		await applyHistoryDeltas({
			historyId: '2000000',
			history: [
				{
					labelsAdded: [{ message: { id: 'm1', threadId: 't1' }, labelIds: ['STARRED'] }]
				}
			]
		});
		const row = await db.messages.get('t1');
		expect(row?.isStarred).toBe(true);
	});

	it('labelsRemoved UNREAD flips isRead to true', async () => {
		await db.messages.put(
			makeRow({ threadId: 't1', labelIds: ['INBOX', 'UNREAD'], isRead: false })
		);
		await applyHistoryDeltas({
			historyId: '2000000',
			history: [
				{
					labelsRemoved: [{ message: { id: 'm1', threadId: 't1' }, labelIds: ['UNREAD'] }]
				}
			]
		});
		const row = await db.messages.get('t1');
		expect(row?.labelIds).not.toContain('UNREAD');
		expect(row?.isRead).toBe(true);
	});

	it('messagesAdded surfaces in needsBatchFetch', async () => {
		const { needsBatchFetch } = await applyHistoryDeltas({
			historyId: '2000000',
			history: [
				{ messagesAdded: [{ message: { id: 'new1', threadId: 't-new' } }] },
				{ messagesAdded: [{ message: { id: 'new2', threadId: 't-new2' } }] }
			]
		});
		expect(needsBatchFetch).toEqual([
			{ id: 'new1', threadId: 't-new' },
			{ id: 'new2', threadId: 't-new2' }
		]);
	});

	it('label change on unknown thread is a no-op (no row inserted)', async () => {
		await applyHistoryDeltas({
			historyId: '2000000',
			history: [
				{
					labelsAdded: [{ message: { id: 'mX', threadId: 'tX' }, labelIds: ['STARRED'] }]
				}
			]
		});
		expect(await db.messages.count()).toBe(0);
	});

	it('returns finalHistoryId from the response', async () => {
		const r = await applyHistoryDeltas({ historyId: '2000050', history: [] });
		expect(r.finalHistoryId).toBe('2000050');
	});

	it('messagesDeleted entries are ignored', async () => {
		await db.messages.put(makeRow({ threadId: 't1' }));
		const r = await applyHistoryDeltas({
			historyId: '2000000',
			history: [{ messagesDeleted: [{ message: { id: 'm1', threadId: 't1' } }] }]
		});
		expect(r.needsBatchFetch).toEqual([]);
		// Row still present — messagesDeleted is Phase 5 territory.
		expect(await db.messages.get('t1')).toBeTruthy();
	});
});
