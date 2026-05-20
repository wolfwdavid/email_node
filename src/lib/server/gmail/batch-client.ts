import { backoff, BackoffExhaustedError } from '$lib/sync/backoff';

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
 * Server code (this file) cannot write to Dexie; instead it surfaces these
 * events and the browser-side caller translates them via emit-error.ts.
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

export const BATCH_SIZE_DEFAULT = 50; // Google's recommended cap (hard limit is 100)
export const BATCH_SIZE_FIRST_RENDER = 10; // First batch — drives <5s first render
export const BATCH_ENDPOINT = 'https://www.googleapis.com/batch/gmail/v1';
export const INTER_BATCH_PAUSE_MS = 250;

function buildMultipartBody(ids: string[], boundary: string): string {
	// PITFALL 3 — sub-request URLs are PATH-only inside multipart bodies.
	// NEVER include the https:// prefix here.
	const parts = ids.map((id, i) => {
		const path = `/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`;
		return [
			`--${boundary}`,
			'Content-Type: application/http',
			`Content-ID: <item${i + 1}>`,
			'',
			`GET ${path}`,
			'Accept: application/json',
			''
		].join('\r\n');
	});
	return parts.join('\r\n') + `\r\n--${boundary}--\r\n`;
}

/** Parse a multipart/mixed response body into per-sub-request results. */
export function parseMultipartResponse(body: string, boundary: string): BatchSubResult[] {
	// Split on the boundary marker; drop any empty leading segment or the
	// trailing "--" close marker.
	const segments = body
		.split(`--${boundary}`)
		.map((p) => p.replace(/^\r?\n/, ''))
		.filter((p) => p.trim() && !p.startsWith('--'));

	const results: BatchSubResult[] = [];
	for (const segment of segments) {
		const contentIdMatch = segment.match(/Content-ID:\s*<([^>]+)>/i);
		const statusMatch = segment.match(/HTTP\/1\.\d\s+(\d{3})/);
		const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;

		// Body is everything after the second blank-line separator.
		// First blank line ends the part headers (Content-Type / Content-ID);
		// the inner HTTP status starts a fresh block; second blank line ends
		// the inner HTTP headers and the JSON body follows.
		let parsedBody: GmailMessageResource | null = null;
		if (status >= 200 && status < 300) {
			const blankLineSplit = segment.split(/\r?\n\r?\n/);
			// blankLineSplit ≥ 3 when both blank lines are present:
			//   [part-headers, http-headers, body, …]
			if (blankLineSplit.length >= 3) {
				const rawBody = blankLineSplit.slice(2).join('\r\n\r\n').trim();
				try {
					parsedBody = JSON.parse(rawBody);
				} catch {
					parsedBody = null;
				}
			}
		}

		results.push({
			contentId: contentIdMatch?.[1] ?? '',
			status,
			body: parsedBody
		});
	}
	return results;
}

function extractBoundary(contentType: string): string {
	const m = contentType.match(/boundary=([^;]+)/);
	if (!m) throw new Error(`No boundary in Content-Type: ${contentType}`);
	return m[1].replace(/^"|"$/g, '');
}

async function postOneBatch(
	ids: string[],
	accessToken: string,
	events: BatchClientEvent[]
): Promise<BatchSubResult[]> {
	const boundary = `batch_boundary_${Math.random().toString(36).slice(2, 10)}`;
	const body = buildMultipartBody(ids, boundary);

	// Retry loop driven by the backoff singleton.
	while (true) {
		const resp = await fetch(BATCH_ENDPOINT, {
			method: 'POST',
			headers: {
				Authorization: `Bearer ${accessToken}`,
				'Content-Type': `multipart/mixed; boundary=${boundary}`
			},
			body
		});

		if (resp.status === 429 || (resp.status >= 500 && resp.status < 600)) {
			// Retryable — emit backoff event and wait.
			const retryAfterHeader = resp.headers.get('Retry-After');
			const retryAfterMs = retryAfterHeader ? parseInt(retryAfterHeader, 10) * 1000 : undefined;
			events.push({
				kind: 'backoff',
				payload: { delayMs: retryAfterMs ?? 0, retryAfterMs, httpStatus: resp.status }
			});
			try {
				await backoff.wait(retryAfterMs);
				continue;
			} catch (err) {
				if (err instanceof BackoffExhaustedError) {
					events.push({
						kind: 'gmail_http',
						payload: { httpStatus: resp.status, endpoint: BATCH_ENDPOINT, batchSize: ids.length }
					});
					throw err;
				}
				throw err;
			}
		}

		if (!resp.ok) {
			// Non-retryable 4xx (excluding 429 above).
			events.push({
				kind: 'gmail_http',
				payload: { httpStatus: resp.status, endpoint: BATCH_ENDPOINT, batchSize: ids.length }
			});
			throw new Error(`gmailBatchGet failed: HTTP ${resp.status}`);
		}

		// Success — parse the multipart body.
		backoff.reset();
		const responseBoundary = extractBoundary(resp.headers.get('Content-Type') ?? '');
		const text = await resp.text();
		return parseMultipartResponse(text, responseBoundary);
	}
}

/**
 * Fetch metadata for up to BATCH_SIZE_DEFAULT messageIds per outer POST.
 * Inputs larger than BATCH_SIZE_DEFAULT are split into multiple outer POSTs,
 * each retried independently via the backoff singleton on 429/5xx (with
 * `Retry-After` honored). Per-sub-request 4xx (e.g. 404 deleted message)
 * lands in the result array with body=null and is NOT a retry trigger.
 *
 * Returns `{ results, events }`. `events` is the structured payload the
 * browser state machine translates into Dexie writes via emit-error.ts.
 */
export async function gmailBatchGet(
	messageIds: string[],
	accessToken: string
): Promise<BatchClientResult> {
	const results: BatchSubResult[] = [];
	const events: BatchClientEvent[] = [];

	if (messageIds.length === 0) {
		// Still post once so callers can use this as a connectivity check.
		// (matches the existing test for Authorization header.)
		const chunkResults = await postOneBatch([], accessToken, events);
		results.push(...chunkResults);
		return { results, events };
	}

	for (let i = 0; i < messageIds.length; i += BATCH_SIZE_DEFAULT) {
		const chunk = messageIds.slice(i, i + BATCH_SIZE_DEFAULT);
		const chunkResults = await postOneBatch(chunk, accessToken, events);
		results.push(...chunkResults);
		// Inter-batch pause to avoid the 250 quota-units/sec burst limit.
		if (i + BATCH_SIZE_DEFAULT < messageIds.length) {
			await new Promise((r) => setTimeout(r, INTER_BATCH_PAUSE_MS));
		}
	}
	return { results, events };
}
