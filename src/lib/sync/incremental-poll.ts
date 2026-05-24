import { db, type MessageRow } from '$lib/db/schema';
import { applyHistoryDeltas } from './apply-history';
import { logHistoryFallback, logGmailError, logBackoff } from './emit-error';
import { parseGmailMessageToRow } from './parse-message';
import type { BatchClientResult, GmailMessageResource } from './batch-constants';

/**
 * Incremental sync poll loop (SYNC-02 + SYNC-07).
 *
 * Visibility-aware cadence: 5 minutes when document is visible, 30 minutes when
 * hidden. The visibilitychange handler reschedules immediately — no waiting for
 * the next tick of the long timer.
 *
 * Poll lifecycle:
 *   scheduleNextPoll → setTimeout → runIncrementalPoll → scheduleNextPoll
 *
 * Polls do NOT overlap: a new timer is only scheduled after the previous poll
 * completes (in the setTimeout callback's finally block). If a new schedule call
 * arrives mid-poll (e.g. visibilitychange), it cancels the pending timer but the
 * in-flight poll continues; the post-poll reschedule then picks the new cadence.
 *
 * SYNC-07 fallback: if /api/gmail/history returns 404, the stored historyId has
 * expired beyond Gmail's retention window. We log a `history_fallback` row, reset
 * syncState to `fetching_recent` with a fresh baseline historyId, and reboot the
 * state machine which re-runs the recent-window sync. `bulkPut` upserts keep
 * already-synced rows intact.
 */

export const POLL_INTERVAL_FOCUSED_MS = 5 * 60_000;
export const POLL_INTERVAL_HIDDEN_MS = 30 * 60_000;

let pollTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight = false;
let visibilityHandlerInstalled = false;

export function scheduleNextPoll(): void {
	if (pollTimer) {
		clearTimeout(pollTimer);
		pollTimer = null;
	}
	const intervalMs =
		typeof document !== 'undefined' && document.visibilityState === 'visible'
			? POLL_INTERVAL_FOCUSED_MS
			: POLL_INTERVAL_HIDDEN_MS;

	pollTimer = setTimeout(async () => {
		pollTimer = null;
		if (inFlight) {
			// Defensive — if a poll is somehow still running, reschedule for later.
			scheduleNextPoll();
			return;
		}
		inFlight = true;
		try {
			await runIncrementalPoll();
		} catch (err) {
			// Log and keep polling — the chip surfaces the error.
			console.error('runIncrementalPoll failed', err);
		} finally {
			inFlight = false;
			scheduleNextPoll();
		}
	}, intervalMs);

	if (!visibilityHandlerInstalled && typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', scheduleNextPoll);
		visibilityHandlerInstalled = true;
	}
}

export function stopIncrementalPoll(): void {
	if (pollTimer) {
		clearTimeout(pollTimer);
		pollTimer = null;
	}
	if (visibilityHandlerInstalled && typeof document !== 'undefined') {
		document.removeEventListener('visibilitychange', scheduleNextPoll);
		visibilityHandlerInstalled = false;
	}
}

export async function runIncrementalPoll(): Promise<void> {
	const state = await db.syncState.get(1);
	if (!state || !state.historyId) return; // no baseline yet — nothing to poll
	if (state.phase !== 'live') return; // only poll in live state

	const baseUrl =
		typeof window !== 'undefined' && window.location && window.location.origin !== 'null'
			? window.location.origin
			: 'http://localhost';
	const url = new URL('/api/gmail/history', baseUrl);
	url.searchParams.set('startHistoryId', state.historyId);

	const resp = await fetch(url.toString());
	if (resp.status === 404) {
		await handleHistoryFallback(state.historyId);
		return;
	}
	if (!resp.ok) {
		await logGmailError(resp.status, '/api/gmail/history');
		return;
	}
	const historyResp = await resp.json();

	// Apply label deltas + collect messageAdded ids for batch-fetch.
	const { needsBatchFetch, finalHistoryId } = await applyHistoryDeltas(historyResp);

	if (needsBatchFetch.length > 0) {
		const batchUrl = new URL('/api/gmail/batch-get', baseUrl);
		const batchResp = await fetch(batchUrl.toString(), {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ ids: needsBatchFetch.map((m) => m.id) })
		});
		if (batchResp.ok) {
			const { results, events } = (await batchResp.json()) as BatchClientResult;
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
			const rowsByThread = new Map<string, MessageRow>();
			for (const sub of results) {
				if (sub.status === 200 && sub.body) {
					const row = parseGmailMessageToRow(sub.body as GmailMessageResource);
					const existing = rowsByThread.get(row.threadId);
					if (!existing || row.internalDate > existing.internalDate) {
						rowsByThread.set(row.threadId, row);
					}
				}
			}
			if (rowsByThread.size > 0) {
				await db.messages.bulkPut(Array.from(rowsByThread.values()));
			}
		}
	}

	// Advance historyId + lastSuccessfulPollAt.
	const current = await db.syncState.get(1);
	if (current) {
		await db.syncState.put({
			...current,
			historyId: finalHistoryId ?? current.historyId,
			lastSuccessfulPollAt: Date.now(),
			lastAttemptedAt: Date.now()
		});
	}
}

async function handleHistoryFallback(staleHistoryId: string): Promise<void> {
	await logHistoryFallback(staleHistoryId);
	const state = await db.syncState.get(1);
	if (!state) return;

	// Fetch a fresh historyId baseline from /api/sync/start.
	const baseUrl =
		typeof window !== 'undefined' && window.location && window.location.origin !== 'null'
			? window.location.origin
			: 'http://localhost';
	const startUrl = new URL('/api/sync/start', baseUrl);
	const startResp = await fetch(startUrl.toString());
	if (!startResp.ok) return;
	const { historyId: newHistoryId } = (await startResp.json()) as { historyId: string };

	// Reset state machine to fetching_recent with the fresh baseline. bulkPut
	// upserts in the subsequent re-sync keep already-synced rows intact (SYNC-07).
	await db.syncState.put({
		...state,
		phase: 'fetching_recent',
		historyId: newHistoryId,
		recentPageToken: null,
		recentDone: 0,
		recentTotal: null,
		lastAttemptedAt: Date.now()
	});

	// Reboot the state machine to resume the recent-window sync. Dynamic import
	// breaks the circular dep at module-load time — state-machine.ts imports
	// scheduleNextPoll from this module, so a top-level import here would cycle.
	//
	// Fire-and-forget intentionally: the chip surfaces D-04's "history expired"
	// text only while phase === 'fetching_recent' AND the most-recent error is
	// kind: 'history_fallback'. If we awaited the reboot here, the recent-window
	// re-sync would complete inline and the chip would never get to render the
	// fallback state to a real user — they'd just see "syncing recent" then
	// "up to date" with no signal that a fallback happened. The re-sync runs
	// as a separate macrotask so the chip's liveQuery picks up the
	// fetching_recent phase first.
	const { bootSyncStateMachine } = await import('./state-machine');
	void bootSyncStateMachine().catch((err) => {
		console.error('bootSyncStateMachine recovery failed', err);
	});
}
