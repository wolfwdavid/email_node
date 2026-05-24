/**
 * Shared batch-client constants + result/event types.
 *
 * Lives in $lib/sync/ (NOT $lib/server/) because the browser-side state
 * machine needs both the batch-size constants AND the BatchClientResult /
 * BatchClientEvent type shapes returned by /api/gmail/batch-get.
 *
 * The server module ($lib/server/gmail/batch-client.ts) re-exports these
 * so server callers don't need to know they were relocated.
 */

export const BATCH_SIZE_DEFAULT = 50; // Google's recommended cap (hard limit is 100)
export const BATCH_SIZE_FIRST_RENDER = 10; // First batch — drives <5s first render
export const BATCH_ENDPOINT = 'https://www.googleapis.com/batch/gmail/v1';
export const INTER_BATCH_PAUSE_MS = 250;

/**
 * Gmail v1 message resource — minimal fields requested via format=metadata.
 */
export interface GmailMessageResource {
	id: string;
	threadId: string;
	labelIds?: string[];
	snippet?: string;
	internalDate?: string;
	payload?: { headers?: Array<{ name?: string; value?: string }> };
}

/** A parsed sub-response inside a batch reply. */
export interface BatchSubResult {
	/** Original Content-ID we set on the sub-request (or response part if echoed). */
	contentId: string;
	/** Sub-response HTTP status code (200, 404, …). */
	status: number;
	/** Parsed JSON body, or null if non-2xx or unparseable. */
	body: GmailMessageResource | null;
}

/**
 * Structured event emitted by the batch client during the call.
 * Server code returns these; the browser-side state machine translates them
 * into Dexie writes via emit-error.ts.
 */
export interface BatchClientEvent {
	kind: 'backoff' | 'gmail_http';
	payload: {
		delayMs?: number;
		retryAfterMs?: number;
		httpStatus?: number;
		endpoint?: string;
		batchSize?: number;
	};
}

export interface BatchClientResult {
	results: BatchSubResult[];
	events: BatchClientEvent[];
}
