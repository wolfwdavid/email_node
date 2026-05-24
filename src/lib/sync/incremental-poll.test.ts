// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { db } from '$lib/db/schema';
import {
	POLL_INTERVAL_FOCUSED_MS,
	POLL_INTERVAL_HIDDEN_MS,
	runIncrementalPoll,
	scheduleNextPoll,
	stopIncrementalPoll
} from './incremental-poll';

const server = setupServer(
	http.get('*/api/gmail/history', ({ request }) => {
		const url = new URL(request.url);
		const startHistoryId = url.searchParams.get('startHistoryId');
		if (startHistoryId === 'expired_id') {
			return new HttpResponse(null, { status: 404 });
		}
		if (startHistoryId === 'with_added') {
			return HttpResponse.json({
				history: [
					{
						messagesAdded: [
							{
								message: {
									id: 'm-new',
									threadId: 't-new',
									labelIds: ['INBOX', 'UNREAD']
								}
							}
						]
					}
				],
				historyId: '2000001'
			});
		}
		return HttpResponse.json({ history: [], historyId: '1000001' });
	}),
	http.get('*/api/sync/start', () => HttpResponse.json({ historyId: '3000000' })),
	http.post('*/api/gmail/batch-get', async ({ request }) => {
		const body = (await request.json()) as { ids: string[] };
		return HttpResponse.json({
			results: body.ids.map((id) => ({
				contentId: id,
				status: 200,
				body: {
					id,
					threadId: id.replace('m-', 't-'),
					labelIds: ['INBOX', 'UNREAD'],
					snippet: 'new mail',
					internalDate: '1800000000000',
					payload: {
						headers: [
							{ name: 'From', value: 'noreply@example.com' },
							{ name: 'Subject', value: 'Hi' }
						]
					}
				}
			})),
			events: []
		});
	}),
	// /api/gmail/messages handler for any post-fallback re-sync calls.
	http.get('*/api/gmail/messages', () =>
		HttpResponse.json({ messages: [], nextPageToken: null, resultSizeEstimate: 0 })
	)
);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
	server.resetHandlers();
	stopIncrementalPoll();
});
afterAll(() => server.close());

beforeEach(async () => {
	await db.messages.clear();
	await db.syncState.clear();
	await db.errors.clear();
});

describe('scheduleNextPoll — SYNC-02 cadence', () => {
	it('schedules a timer when document is visible (5 min cadence)', () => {
		vi.useFakeTimers();
		Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
		scheduleNextPoll();
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		// Constants are exported for the chip and external tooling.
		expect(POLL_INTERVAL_FOCUSED_MS).toBe(5 * 60_000);
		vi.useRealTimers();
	});

	it('schedules a timer when document is hidden (30 min cadence)', () => {
		vi.useFakeTimers();
		Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
		scheduleNextPoll();
		expect(vi.getTimerCount()).toBeGreaterThan(0);
		expect(POLL_INTERVAL_HIDDEN_MS).toBe(30 * 60_000);
		vi.useRealTimers();
	});

	it('reschedules immediately on visibilitychange (clearTimeout called)', () => {
		vi.useFakeTimers();
		const clearSpy = vi.spyOn(global, 'clearTimeout');
		Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
		scheduleNextPoll();
		// Flip visibility — the visibilitychange handler should cancel the existing timer.
		Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
		expect(clearSpy).toHaveBeenCalled();
		vi.useRealTimers();
	});
});

describe('runIncrementalPoll — happy path', () => {
	it('advances historyId and lastSuccessfulPollAt on success', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'live',
			historyId: '1000000',
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		await runIncrementalPoll();
		const state = await db.syncState.get(1);
		expect(state?.historyId).toBe('1000001');
		expect(state?.lastSuccessfulPollAt).toBeGreaterThan(0);
	});

	it('batch-fetches and bulkPuts new messages from messagesAdded', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'live',
			historyId: 'with_added',
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		await runIncrementalPoll();
		expect(await db.messages.count()).toBe(1);
		const row = await db.messages.get('t-new');
		expect(row?.messageId).toBe('m-new');
	});

	it('skips polling when phase !== live', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'fetching_recent',
			historyId: '1000000',
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		const before = (await db.syncState.get(1))?.historyId;
		await runIncrementalPoll();
		const after = (await db.syncState.get(1))?.historyId;
		// historyId must not have advanced.
		expect(after).toBe(before);
	});
});

describe('runIncrementalPoll — SYNC-07 fallback', () => {
	it('logs history_fallback and resets to fetching_recent on 404', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'live',
			historyId: 'expired_id',
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		await runIncrementalPoll();
		// Allow async fallback (which dynamically imports state-machine) to run.
		await new Promise((r) => setTimeout(r, 50));
		const errs = await db.errors.toArray();
		expect(errs.some((e) => e.kind === 'history_fallback')).toBe(true);
		const state = await db.syncState.get(1);
		// After fallback the state may be 'fetching_recent' mid-recovery or
		// 'live' if recovery completed inline — both are acceptable.
		expect(['fetching_recent', 'live']).toContain(state?.phase);
		// historyId is the freshly-fetched baseline (3000000) or a later increment,
		// never the stale 'expired_id'.
		expect(state?.historyId).not.toBe('expired_id');
	});
});
