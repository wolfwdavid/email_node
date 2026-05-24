import { db, type MessageRow, type SyncStateRow } from '$lib/db/schema';
import { logBackoff, logGmailError } from './emit-error';
import { parseGmailMessageToRow } from './parse-message';
import { scheduleNextPoll, stopIncrementalPoll } from './incremental-poll';
import {
	BATCH_SIZE_DEFAULT,
	BATCH_SIZE_FIRST_RENDER,
	INTER_BATCH_PAUSE_MS,
	type BatchClientResult,
	type GmailMessageResource
} from './batch-constants';

export type SyncPhase = 'idle' | 'fetching_recent' | 'fetching_history' | 'live';

let stopRequested = false;

/**
 * Boot/resume the browser-side sync state machine.
 * Idempotent — call on every /universe mount.
 *
 * NO accountEmail parameter (BLOCKER 7 Option B). Server proxy routes authenticate
 * via event.locals.accountEmail (cookie session set in (app)/+layout.server.ts).
 * The browser never needs the email for auth.
 *
 * Resume rules:
 * - phase=undefined or 'idle'  → startInitialSync
 * - phase='fetching_recent'    → resume from recentPageToken / recentDone
 * - phase='fetching_history'   → Phase 6 territory (skipped; transitions to live)
 * - phase='live'               → no work here (Plan 02-04 owns incremental polling)
 */
export async function bootSyncStateMachine(): Promise<void> {
	stopRequested = false;
	const state = await db.syncState.get(1);

	if (!state || state.phase === 'idle') {
		await startInitialSync();
		return;
	}
	if (state.phase === 'fetching_recent') {
		await runFetchingRecentLoop(state);
		return;
	}
	if (state.phase === 'fetching_history') {
		// Phase 6 territory — Phase 2 skips straight to live.
		await transitionToLive();
		return;
	}
	// phase === 'live' → boot incremental polling (Plan 02-04).
	scheduleNextPoll();
}

/** Stop the in-flight sync loop (used on unmount or disconnect). */
export function stopSyncStateMachine(): void {
	stopRequested = true;
	// Plan 02-04 — cancel any pending incremental poll timer and remove the
	// visibilitychange handler so the page can be torn down cleanly.
	stopIncrementalPoll();
}

async function startInitialSync(): Promise<void> {
	const startResp = await fetch('/api/sync/start');
	if (startResp.status === 401 || startResp.redirected) {
		// SvelteKit redirect followed automatically — bail out, caller handles auth.
		return;
	}
	if (!startResp.ok) throw new Error(`sync/start failed: ${startResp.status}`);
	const { historyId } = (await startResp.json()) as { historyId: string };

	const initial: SyncStateRow = {
		id: 1,
		phase: 'fetching_recent',
		historyId,
		recentPageToken: null,
		recentDone: 0,
		recentTotal: null,
		historyPageToken: null,
		historyDone: 0,
		historyTotal: null,
		lastSuccessfulPollAt: null,
		lastAttemptedAt: Date.now()
	};
	// Cold-start seed — single non-transactional write that creates the singleton row.
	// All subsequent checkpoint writes happen inside the atomic db.transaction below.
	await db.syncState.put(initial);
	await runFetchingRecentLoop(initial);
}

async function runFetchingRecentLoop(initialState: SyncStateRow): Promise<void> {
	let pageToken: string | null = initialState.recentPageToken;
	let recentDone = initialState.recentDone;
	let recentTotal = initialState.recentTotal;
	let isFirstBatch = recentDone === 0;

	const collected: Array<{ id: string; threadId: string }> = [];

	// Iterate pages of users.messages.list. After each page we drain via batch-get.
	do {
		if (stopRequested) return;

		const url = new URL('/api/gmail/messages', window.location.origin);
		url.searchParams.set('q', 'newer_than:30d');
		url.searchParams.set('maxResults', '500');
		if (pageToken) url.searchParams.set('pageToken', pageToken);

		const listResp = await fetch(url.toString());
		if (!listResp.ok) throw new Error(`messages list failed: ${listResp.status}`);
		const listData = (await listResp.json()) as {
			messages: Array<{ id: string; threadId: string }>;
			nextPageToken: string | null;
			resultSizeEstimate: number;
		};

		if (recentTotal === null) recentTotal = listData.resultSizeEstimate;

		// Filter out ids already in Dexie to avoid wasteful re-fetches (SYNC-04).
		const idsToFetch = await filterUnknownIds(listData.messages.map((m) => m.id));
		collected.push(...listData.messages.filter((m) => idsToFetch.includes(m.id)));
		pageToken = listData.nextPageToken;

		// WARNING 12 — NO bare pre-batch db.syncState.put here. Every checkpoint write
		// happens INSIDE the atomic db.transaction below alongside the message bulkPut.

		// Drain collected ids in batches.
		while (collected.length > 0) {
			if (stopRequested) return;
			const batchSize = isFirstBatch ? BATCH_SIZE_FIRST_RENDER : BATCH_SIZE_DEFAULT;
			const batchIds = collected.splice(0, batchSize).map((m) => m.id);
			if (batchIds.length === 0) break;

			const batchResp = await fetch('/api/gmail/batch-get', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ ids: batchIds })
			});
			if (!batchResp.ok) throw new Error(`batch-get failed: ${batchResp.status}`);
			const { results, events } = (await batchResp.json()) as BatchClientResult;

			// Translate server-side events to error-log writes (D-18 rows).
			for (const ev of events) {
				if (ev.kind === 'backoff') {
					await logBackoff(ev.payload.delayMs ?? 0, ev.payload.retryAfterMs);
				} else if (ev.kind === 'gmail_http') {
					await logGmailError(
						ev.payload.httpStatus ?? 0,
						ev.payload.endpoint ?? '/batch/gmail/v1',
						ev.payload.batchSize
					);
				}
			}

			// Dedupe by threadId — keep the row with the highest internalDate per thread.
			const parsedByThread = new Map<string, MessageRow>();
			for (const sub of results) {
				if (sub.status === 200 && sub.body) {
					const row = parseGmailMessageToRow(sub.body as GmailMessageResource);
					const existing = parsedByThread.get(row.threadId);
					if (!existing || row.internalDate > existing.internalDate) {
						parsedByThread.set(row.threadId, row);
					}
				}
			}
			const rows = Array.from(parsedByThread.values());

			// PITFALL 4 — atomic transaction: data + checkpoint together (SYNC-06).
			recentDone += rows.length;
			await db.transaction('rw', db.messages, db.syncState, async () => {
				await db.messages.bulkPut(rows);
				await db.syncState.put({
					...initialState,
					phase: 'fetching_recent',
					recentPageToken: pageToken,
					recentDone,
					recentTotal,
					lastAttemptedAt: Date.now()
				});
			});

			isFirstBatch = false;
			// PITFALL 5 — inter-batch pause to stay below the 250 quota-units/sec burst limit.
			await new Promise((r) => setTimeout(r, INTER_BATCH_PAUSE_MS));
		}
	} while (pageToken);

	await transitionToLive();
}

async function transitionToLive(): Promise<void> {
	const state = await db.syncState.get(1);
	if (!state) return;
	await db.syncState.put({
		...state,
		phase: 'live',
		recentPageToken: null,
		lastSuccessfulPollAt: Date.now()
	});
	// Plan 02-04 — start the incremental poll loop. scheduleNextPoll is
	// idempotent and visibility-aware; it will use the focused cadence (5 min)
	// or hidden cadence (30 min) based on document.visibilityState.
	scheduleNextPoll();
}

/**
 * Return only the ids NOT already present in db.messages.
 *
 * Trade-off note (recorded for SUMMARY): bulkGet by messageId is not indexed
 * (the messages PK is threadId). At Phase 2 scale (≤2k rows for the 30-day
 * window), toArray() is sub-5ms. When Phase 6's full-history backfill lands,
 * this gets replaced with a `messageId` index (Phase 3 schema bump territory).
 */
async function filterUnknownIds(ids: string[]): Promise<string[]> {
	if (ids.length === 0) return [];
	const existing = new Set((await db.messages.toArray()).map((r) => r.messageId));
	return ids.filter((id) => !existing.has(id));
}
