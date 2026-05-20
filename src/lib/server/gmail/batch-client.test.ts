import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
	gmailBatchGet,
	parseMultipartResponse,
	BATCH_ENDPOINT,
	BATCH_SIZE_DEFAULT,
	BATCH_SIZE_FIRST_RENDER,
	INTER_BATCH_PAUSE_MS
} from './batch-client';
import { buildBatchMultipartResponse } from '../../../mocks/fixtures/messages';
import { backoff } from '../../sync/backoff';

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
	server.resetHandlers();
	backoff.reset();
});
afterAll(() => server.close());

describe('gmailBatchGet — SYNC-03 batch mechanics', () => {
	it('builds path-only sub-request URLs (Pitfall 3)', async () => {
		let capturedBody = '';
		server.use(
			http.post(BATCH_ENDPOINT, async ({ request }) => {
				capturedBody = await request.text();
				return new HttpResponse(buildBatchMultipartResponse(['m-stripe-0']), {
					headers: { 'Content-Type': 'multipart/mixed; boundary=batch_response_boundary' }
				});
			})
		);
		await gmailBatchGet(['m-stripe-0'], 'token');
		// Sub-request URL must be PATH-only, never full https://.
		expect(capturedBody).toMatch(/GET \/gmail\/v1\/users\/me\/messages\/m-stripe-0/);
		expect(capturedBody).not.toMatch(/GET https:\/\//);
	});

	it('sets Authorization: Bearer on outer request', async () => {
		let capturedAuth = '';
		server.use(
			http.post(BATCH_ENDPOINT, ({ request }) => {
				capturedAuth = request.headers.get('Authorization') ?? '';
				return new HttpResponse(buildBatchMultipartResponse(['m-stripe-0']), {
					headers: { 'Content-Type': 'multipart/mixed; boundary=batch_response_boundary' }
				});
			})
		);
		await gmailBatchGet(['m-stripe-0'], 'my_access_token');
		expect(capturedAuth).toBe('Bearer my_access_token');
	});

	it('splits >50 ids into multiple outer POSTs', async () => {
		let postCount = 0;
		server.use(
			http.post(BATCH_ENDPOINT, async ({ request }) => {
				postCount++;
				const body = await request.text();
				const ids = Array.from(body.matchAll(/\/gmail\/v1\/users\/me\/messages\/([^?\s]+)/g)).map(
					(m) => m[1]
				);
				return new HttpResponse(buildBatchMultipartResponse(ids), {
					headers: { 'Content-Type': 'multipart/mixed; boundary=batch_response_boundary' }
				});
			})
		);
		// 60 ids -> two batches (50 + 10) — the second batch's ids won't be in fixtures
		// (buildBatchMultipartResponse will return undefined for missing ids), but that
		// is fine because the test only asserts post count.
		const ids = Array.from({ length: 60 }, (_, i) => `m-stripe-${i % 10}`);
		await gmailBatchGet(ids, 'token');
		expect(postCount).toBe(2);
	});

	it('parses multipart response into BatchSubResult[]', async () => {
		server.use(
			http.post(BATCH_ENDPOINT, () => {
				return new HttpResponse(buildBatchMultipartResponse(['m-stripe-0', 'm-stripe-1']), {
					headers: { 'Content-Type': 'multipart/mixed; boundary=batch_response_boundary' }
				});
			})
		);
		const { results } = await gmailBatchGet(['m-stripe-0', 'm-stripe-1'], 'token');
		expect(results).toHaveLength(2);
		expect(results[0].status).toBe(200);
		expect(results[0].body?.id).toBe('m-stripe-0');
		expect(results[1].body?.id).toBe('m-stripe-1');
	});

	it('emits backoff event on 429 + retries (honors Retry-After)', async () => {
		vi.useFakeTimers();
		let count = 0;
		server.use(
			http.post(BATCH_ENDPOINT, () => {
				count++;
				if (count === 1) {
					return new HttpResponse(null, {
						status: 429,
						headers: { 'Retry-After': '1' }
					});
				}
				return new HttpResponse(buildBatchMultipartResponse(['m-stripe-0']), {
					headers: { 'Content-Type': 'multipart/mixed; boundary=batch_response_boundary' }
				});
			})
		);
		const p = gmailBatchGet(['m-stripe-0'], 'token');
		// Drain pending microtasks before advancing fake timers so the fetch resolves first.
		await vi.advanceTimersByTimeAsync(1000);
		const { results, events } = await p;
		expect(count).toBe(2);
		expect(results).toHaveLength(1);
		expect(events.some((e) => e.kind === 'backoff')).toBe(true);
		vi.useRealTimers();
	});

	it('throws BackoffExhaustedError after MAX_ATTEMPTS of 429s', async () => {
		vi.useFakeTimers();
		server.use(
			http.post(
				BATCH_ENDPOINT,
				() => new HttpResponse(null, { status: 429, headers: { 'Retry-After': '1' } })
			)
		);
		const p = gmailBatchGet(['m-x'], 'token');
		// Attach the rejection assertion immediately so the promise has a
		// handler before any rejection lands — avoids stray unhandled-rejection
		// warnings while we advance timers across the 5 retry windows.
		const rejected = expect(p).rejects.toThrow(/backoff/i);
		for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(1000);
		await rejected;
		vi.useRealTimers();
	});

	it('exports the expected size constants', () => {
		expect(BATCH_SIZE_DEFAULT).toBe(50);
		expect(BATCH_SIZE_FIRST_RENDER).toBe(10);
		expect(INTER_BATCH_PAUSE_MS).toBe(250);
		expect(BATCH_ENDPOINT).toBe('https://www.googleapis.com/batch/gmail/v1');
	});
});

describe('parseMultipartResponse', () => {
	it('returns one BatchSubResult per part with parsed JSON body', () => {
		const body = buildBatchMultipartResponse(['m-stripe-0', 'm-github-0']);
		const results = parseMultipartResponse(body, 'batch_response_boundary');
		expect(results).toHaveLength(2);
		expect(results[0].status).toBe(200);
		expect(results[0].body?.id).toBe('m-stripe-0');
		expect(results[1].body?.id).toBe('m-github-0');
	});
});
