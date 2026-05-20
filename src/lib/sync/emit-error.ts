import { appendError } from '$lib/db/errors';

/**
 * Browser-side error emitters. These translate sync events into D-18-shaped
 * rows in Dexie via 02-01's `appendError`.
 *
 * The server-side batch client must NOT import this file — Dexie cannot run
 * on the server. Server code returns BatchClientEvent[] payloads; the browser
 * state machine (Plan 02-03) iterates those events and calls these helpers.
 */

export async function logBackoff(delayMs: number, retryAfterMs?: number): Promise<void> {
	await appendError({
		ts: Date.now(),
		severity: 'warn',
		kind: 'backoff',
		message: `Rate limited — backing off ${delayMs}ms`,
		context: { delayMs, retryAfterMs }
	});
}

export async function logGmailError(
	httpStatus: number,
	endpoint: string,
	batchSize?: number
): Promise<void> {
	await appendError({
		ts: Date.now(),
		severity: 'error',
		kind: 'gmail_http',
		message: `Gmail ${httpStatus} from ${endpoint}`,
		context: { httpStatus, endpoint, batchSize }
	});
}

export async function logHistoryFallback(historyId: string): Promise<void> {
	await appendError({
		ts: Date.now(),
		severity: 'warn',
		kind: 'history_fallback',
		message: `historyId ${historyId} expired — falling back to 30-day re-sync`,
		context: { historyId }
	});
}
