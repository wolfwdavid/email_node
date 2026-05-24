// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { db } from '$lib/db/schema';
import { bootSyncStateMachine } from './state-machine';
import { fixture30dMessages, fixture30dMetadata } from '../../mocks/fixtures/messages';

// happy-dom sets window.location.href to 'about:blank' by default, so
// `fetch('/api/...')` in our state-machine becomes an absolute URL of
// the form `http://localhost:<port>/api/...` only if we set window.location
// first. We use wildcard `*://*/api/...` patterns so MSW catches whatever
// URL the test environment produces.
const defaultHandlers = [
	http.get('*/api/sync/start', () => HttpResponse.json({ historyId: '1000000' })),
	http.get('*/api/gmail/messages', () =>
		HttpResponse.json({
			messages: fixture30dMessages,
			nextPageToken: null,
			resultSizeEstimate: fixture30dMessages.length
		})
	),
	http.post('*/api/gmail/batch-get', async ({ request }) => {
		const body = (await request.json()) as { ids: string[] };
		const results = body.ids.map((id) => ({
			contentId: id,
			status: 200,
			body: fixture30dMetadata[id]
		}));
		return HttpResponse.json({ results, events: [] });
	})
];

const server = setupServer(...defaultHandlers);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

beforeEach(async () => {
	await db.messages.clear();
	await db.syncState.clear();
	await db.errors.clear();
});

describe('bootSyncStateMachine — SYNC-01 / SYNC-06', () => {
	it('idle → fetching_recent on empty syncState; writes baseline historyId', async () => {
		await bootSyncStateMachine();
		const state = await db.syncState.get(1);
		expect(state?.historyId).toBe('1000000');
		// After full single-page fetch with no nextPageToken, phase transitions to live.
		expect(state?.phase).toBe('live');
	});

	it('writes fixture messages to Dexie (one row per unique threadId)', async () => {
		await bootSyncStateMachine();
		const count = await db.messages.count();
		// 25 unique threadIds in fixture, so 25 messages.
		expect(count).toBe(25);
	});

	it('first batch is BATCH_SIZE_FIRST_RENDER (10) messages', async () => {
		const batchSizes: number[] = [];
		server.use(
			http.post('*/api/gmail/batch-get', async ({ request }) => {
				const body = (await request.json()) as { ids: string[] };
				batchSizes.push(body.ids.length);
				const results = body.ids.map((id) => ({
					contentId: id,
					status: 200,
					body: fixture30dMetadata[id]
				}));
				return HttpResponse.json({ results, events: [] });
			})
		);
		await bootSyncStateMachine();
		expect(batchSizes.length).toBeGreaterThan(0);
		expect(batchSizes[0]).toBe(10);
		expect(batchSizes.slice(1).every((s) => s <= 50)).toBe(true);
	});

	it('resumes from checkpoint when recentPageToken is set', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'fetching_recent',
			historyId: '1000000',
			recentPageToken: 'page2',
			recentDone: 50,
			recentTotal: 100,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: Date.now()
		});
		let observedPageToken: string | null = null;
		server.use(
			http.get('*/api/gmail/messages', ({ request }) => {
				const url = new URL(request.url);
				observedPageToken = url.searchParams.get('pageToken');
				return HttpResponse.json({
					messages: fixture30dMessages,
					nextPageToken: null,
					resultSizeEstimate: 100
				});
			})
		);
		await bootSyncStateMachine();
		expect(observedPageToken).toBe('page2');
	});

	it('translates batch-get events to error-log entries', async () => {
		server.use(
			http.post('*/api/gmail/batch-get', async ({ request }) => {
				const body = (await request.json()) as { ids: string[] };
				const results = body.ids.map((id) => ({
					contentId: id,
					status: 200,
					body: fixture30dMetadata[id]
				}));
				return HttpResponse.json({
					results,
					events: [{ kind: 'backoff', payload: { delayMs: 1000, retryAfterMs: 1000 } }]
				});
			})
		);
		await bootSyncStateMachine();
		const errs = await db.errors.toArray();
		expect(errs.length).toBeGreaterThan(0);
		expect(errs[0].kind).toBe('backoff');
	});

	it('checkpoint write is atomic with message write (BLOCKER 5 — atomic-aware)', async () => {
		// Spy on db.transaction BEFORE booting so we can prove the bulkPut + syncState.put
		// happened inside a single rw transaction covering both tables.
		const txSpy = vi.spyOn(db, 'transaction');

		await bootSyncStateMachine();

		expect(txSpy).toHaveBeenCalled();

		// At least one db.transaction call ran in 'rw' mode against BOTH
		// db.messages AND db.syncState in the same tx.
		const calls = txSpy.mock.calls;
		const hasAtomicMessagesAndSyncState = calls.some((args) => {
			const mode = args[0];
			if (mode !== 'rw') return false;
			const tables = args.slice(1, -1) as unknown[];
			if (tables.length < 2) return false;
			const hasMessages = tables.includes(db.messages as unknown);
			const hasSyncState = tables.includes(db.syncState as unknown);
			return hasMessages && hasSyncState;
		});
		expect(hasAtomicMessagesAndSyncState).toBe(true);

		// Consistency check — after completion, recentDone must equal count in Dexie.
		const state = await db.syncState.get(1);
		const count = await db.messages.count();
		expect(state?.recentDone).toBe(count);

		txSpy.mockRestore();
	});
});
