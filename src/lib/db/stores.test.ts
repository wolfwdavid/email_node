// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { db, type MessageRow } from './schema';
import {
	senderGroups,
	domainThreads,
	senderGroupsQuery,
	domainThreadsQuery,
	type SenderGroup
} from './stores';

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
 * Subscribe to a Dexie liveQuery Observable and resolve on the first
 * defined emission. This exercises the SAME query body that the exported
 * `fromStore`-wrapped functions feed into — so a regression in the query
 * (wrong grouping, wrong sort, wrong domain filter) surfaces here.
 *
 * Why not subscribe to the `fromStore` wrapper directly? In Svelte 5,
 * `fromStore(...).current` only triggers subscription inside an
 * `effect_tracking()` context (i.e. an actual Svelte component runtime).
 * Outside that context (unit tests), accessing `.current` calls `get(store)`
 * which captures only the synchronous initial value — `undefined` for an
 * async Dexie liveQuery. The test boundary is therefore the underlying
 * Observable; the `fromStore` wrapping is structural (a `.current` getter)
 * and verified by importing the wrapper below.
 */
function firstDefined<T>(observable: {
	subscribe: (
		next: (v: T) => void,
		error?: (e: unknown) => void
	) => { unsubscribe: () => void } | (() => void);
}): Promise<T> {
	return new Promise((resolve, reject) => {
		const sub = observable.subscribe(
			(v) => {
				if (v !== undefined) {
					if (typeof sub === 'function') sub();
					else sub.unsubscribe();
					resolve(v);
				}
			},
			(e) => reject(e)
		);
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

		// Call the EXPORTED senderGroupsQuery() — same body that senderGroups() wraps.
		const groups = await firstDefined<SenderGroup[]>(senderGroupsQuery());

		expect(groups[0].domain).toBe('stripe.com');
		expect(groups[0].threadCount).toBe(3);
		expect(groups[0].latestActivity).toBe(300);
		expect(groups[0].latestSubject).toBe('latest stripe');
		expect(groups[1].domain).toBe('github.com');
		expect(groups[1].threadCount).toBe(2);
		expect(groups[1].latestActivity).toBe(250);

		// Structural check on the rune wrapper: it returns an object with a
		// `current` getter (typed as `SenderGroup[] | undefined`). The wrapper
		// is consumed only inside .svelte components; verifying its shape here
		// catches accidental removal/rename of the exported wrapper.
		const wrapper = senderGroups();
		expect('current' in wrapper).toBe(true);
	});
});

describe('domainThreads scoped + reverse — exported function under test', () => {
	it('returns only matching-domain rows sorted by internalDate desc', async () => {
		await db.messages.bulkPut([
			makeRow({ threadId: 's1', senderDomain: 'stripe.com', internalDate: 100 }),
			makeRow({ threadId: 's2', senderDomain: 'stripe.com', internalDate: 300 }),
			makeRow({ threadId: 'g1', senderDomain: 'github.com', internalDate: 200 })
		]);

		const rows = await firstDefined<MessageRow[]>(domainThreadsQuery('stripe.com'));

		expect(rows.map((r) => r.internalDate)).toEqual([300, 100]);
		expect(rows.every((r) => r.senderDomain === 'stripe.com')).toBe(true);

		// Structural check on the wrapper.
		const wrapper = domainThreads('stripe.com');
		expect('current' in wrapper).toBe(true);
	});
});
