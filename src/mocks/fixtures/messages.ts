/**
 * Deterministic Gmail message fixtures for the last-30-days window.
 * Shared between node integration tests (via MSW setupServer) and — once
 * Plan 02-03 wires it — Playwright browser E2E tests (via MSW worker).
 */

export interface GmailMessageResource {
	id: string;
	threadId: string;
	labelIds?: string[];
	snippet?: string;
	internalDate?: string;
	payload?: { headers?: Array<{ name?: string; value?: string }> };
}

/**
 * 25 messages across 4 sender domains.
 * Stable ids so tests can assert on specific entries by id.
 */
export const fixture30dMessages: Array<{ id: string; threadId: string }> = [
	// stripe.com — 10 threads
	...Array.from({ length: 10 }, (_, i) => ({ id: `m-stripe-${i}`, threadId: `t-stripe-${i}` })),
	// github.com — 8 threads
	...Array.from({ length: 8 }, (_, i) => ({ id: `m-github-${i}`, threadId: `t-github-${i}` })),
	// noreply.example — 5 threads
	...Array.from({ length: 5 }, (_, i) => ({ id: `m-noreply-${i}`, threadId: `t-noreply-${i}` })),
	// single-sender.com — 2 threads
	...Array.from({ length: 2 }, (_, i) => ({ id: `m-single-${i}`, threadId: `t-single-${i}` }))
];

function makeMeta(
	id: string,
	threadId: string,
	from: string,
	subject: string,
	internalDate: number,
	labelIds: string[] = ['INBOX']
): GmailMessageResource {
	return {
		id,
		threadId,
		labelIds,
		snippet: `Snippet for ${subject}`,
		internalDate: String(internalDate),
		payload: {
			headers: [
				{ name: 'From', value: from },
				{ name: 'Subject', value: subject },
				{ name: 'Date', value: new Date(internalDate).toUTCString() }
			]
		}
	};
}

/** Base epoch: 2026-05-01T00:00:00Z = 1777939200000 ms */
const BASE_TS = 1777939200000;
const HOUR = 3_600_000;

function senderDomainFor(id: string): string {
	// id pattern: "m-{tag}-{n}" where tag identifies the domain bucket.
	const tag = id.split('-')[1];
	switch (tag) {
		case 'stripe':
			return 'stripe.com';
		case 'github':
			return 'github.com';
		case 'noreply':
			return 'noreply.example';
		case 'single':
			return 'single-sender.com';
		default:
			return 'unknown.example';
	}
}

export const fixture30dMetadata: Record<string, GmailMessageResource> = Object.fromEntries(
	fixture30dMessages.map(({ id, threadId }, idx) => {
		const senderDomain = senderDomainFor(id);
		const from = `noreply@${senderDomain}`;
		const subject = `Subject ${idx}`;
		const internalDate = BASE_TS - idx * HOUR;
		const labels = idx % 3 === 0 ? ['INBOX', 'UNREAD'] : ['INBOX'];
		return [id, makeMeta(id, threadId, from, subject, internalDate, labels)];
	})
);

/**
 * Build a Gmail batch multipart/mixed response body for the given ids.
 * Mirrors the response shape returned by `POST /batch/gmail/v1`.
 */
export function buildBatchMultipartResponse(
	ids: string[],
	boundary = 'batch_response_boundary'
): string {
	const parts = ids.map((id, i) => {
		const meta = fixture30dMetadata[id];
		const body = JSON.stringify(meta);
		return [
			`--${boundary}`,
			'Content-Type: application/http',
			`Content-ID: <response-item${i + 1}>`,
			'',
			'HTTP/1.1 200 OK',
			'Content-Type: application/json',
			`Content-Length: ${body.length}`,
			'',
			body
		].join('\r\n');
	});
	return parts.join('\r\n') + `\r\n--${boundary}--\r\n`;
}
