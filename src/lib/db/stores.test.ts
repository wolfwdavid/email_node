// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { db, type MessageRow } from './schema';
import { senderGroups, domainThreads, type SenderGroup } from './stores';

function makeRow(o: Partial<MessageRow> = {}): MessageRow {
	return {
		threadId: 't',
		messageId: 'm',
		senderDomain: 'a.com',
		senderDisplayName: 'A',
		subject: 's',
		snippet: '',
		internalDate: 0,
		labelIds: [],
		isRead: true,
		isStarred: false,
		...o
	};
}

beforeEach(async () => {
	await db.messages.clear();
});

/**
 * Read the first defined emission from a fromStore-wrapped store.
 * The wrapper exposes a Svelte store contract via `.subscribe`. On first
 * subscribe Svelte will emit synchronously with the current value (which
 * may be `undefined` until Dexie's liveQuery has resolved its first read);
 * we wait for the first non-undefined emission.
 */
function firstDefined<T>(store: {
	subscribe: (cb: (v: T | undefined) => void) => () => void;
}): Promise<T> {
	return new Promise((resolve) => {
		const unsubscribe = store.subscribe((v) => {
			if (v !== undefined) {
				unsubscribe();
				resolve(v);
			}
		});
	});
}

describe('senderGroups projection — exported function under test', () => {
	it('groups by domain, counts threads, surfaces latest activity', async () => {
		await db.messages.bulkPut([
			makeRow({
				threadId: 's1',
				senderDomain: 'stripe.com',
				internalDate: 100,
				subject: 'old',
				senderDisplayName: 'Stripe'
			}),
			makeRow({
				threadId: 's2',
				senderDomain: 'stripe.com',
				internalDate: 300,
				subject: 'latest stripe',
				senderDisplayName: 'Stripe'
			}),
			makeRow({
				threadId: 's3',
				senderDomain: 'stripe.com',
				internalDate: 200,
				senderDisplayName: 'Stripe'
			}),
			makeRow({
				threadId: 'g1',
				senderDomain: 'github.com',
				internalDate: 250,
				subject: 'latest gh',
				senderDisplayName: 'GitHub'
			}),
			makeRow({
				threadId: 'g2',
				senderDomain: 'github.com',
				internalDate: 50,
				senderDisplayName: 'GitHub'
			})
		]);

		// Call the EXPORTED senderGroups() function — a regression in stores.ts will surface here.
		const store = senderGroups();
		const groups = await firstDefined<SenderGroup[]>(store);

		expect(groups[0].domain).toBe('stripe.com');
		expect(groups[0].threadCount).toBe(3);
		expect(groups[0].latestActivity).toBe(300);
		expect(groups[0].latestSubject).toBe('latest stripe');
		expect(groups[1].domain).toBe('github.com');
		expect(groups[1].threadCount).toBe(2);
		expect(groups[1].latestActivity).toBe(250);
	});
});

describe('domainThreads scoped + reverse — exported function under test', () => {
	it('returns only matching-domain rows sorted by internalDate desc', async () => {
		await db.messages.bulkPut([
			makeRow({ threadId: 's1', senderDomain: 'stripe.com', internalDate: 100 }),
			makeRow({ threadId: 's2', senderDomain: 'stripe.com', internalDate: 300 }),
			makeRow({ threadId: 'g1', senderDomain: 'github.com', internalDate: 200 })
		]);

		// Call the EXPORTED domainThreads() function.
		const store = domainThreads('stripe.com');
		const rows = await firstDefined<MessageRow[]>(store);

		expect(rows.map((r) => r.internalDate)).toEqual([300, 100]);
		expect(rows.every((r) => r.senderDomain === 'stripe.com')).toBe(true);
	});
});
