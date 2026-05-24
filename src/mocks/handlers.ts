import { http, HttpResponse } from 'msw';
import { fixture30dMessages, buildBatchMultipartResponse } from './fixtures/messages';

/**
 * Default MSW handlers for the Gmail surfaces touched by Phase 2 sync.
 * Tests opt in by calling `server.listen()` in beforeAll; tests that need
 * to override a handler call `server.use(http.post(...))` per-test.
 */
export const handlers = [
	// users.getProfile — stable baseline historyId for initial sync.
	http.get('https://gmail.googleapis.com/gmail/v1/users/:userId/profile', () => {
		return HttpResponse.json({
			emailAddress: 'mkarurosun@gmail.com',
			messagesTotal: 12345,
			threadsTotal: 4567,
			historyId: '1000000'
		});
	}),

	// users.messages.list — fixture, single page (no nextPageToken).
	http.get('https://gmail.googleapis.com/gmail/v1/users/:userId/messages', ({ request }) => {
		const url = new URL(request.url);
		const q = url.searchParams.get('q');
		if (q?.includes('newer_than:30d')) {
			return HttpResponse.json({
				messages: fixture30dMessages,
				resultSizeEstimate: fixture30dMessages.length
			});
		}
		return HttpResponse.json({ messages: [], resultSizeEstimate: 0 });
	}),

	// /batch/gmail/v1 — multipart/mixed response keyed off the ids the
	// client embedded in the multipart request body.
	http.post('https://www.googleapis.com/batch/gmail/v1', async ({ request }) => {
		const body = await request.text();
		// Naive parse: extract each message id from "GET /gmail/v1/users/me/messages/{id}".
		const ids = Array.from(body.matchAll(/\/gmail\/v1\/users\/me\/messages\/([^?\s]+)/g)).map(
			(m) => m[1]
		);
		const boundary = 'batch_response_boundary';
		const multipart = buildBatchMultipartResponse(ids, boundary);
		return new HttpResponse(multipart, {
			headers: {
				'Content-Type': `multipart/mixed; boundary=${boundary}`
			}
		});
	}),

	// users.history.list — normal response by default; "expired_id" → 404 fallback;
	// "fixture_added" returns a synthetic messagesAdded entry for incremental-poll tests.
	http.get('https://gmail.googleapis.com/gmail/v1/users/:userId/history', ({ request }) => {
		const url = new URL(request.url);
		const startHistoryId = url.searchParams.get('startHistoryId');
		if (startHistoryId === 'expired_id') {
			return new HttpResponse(null, { status: 404 });
		}
		if (startHistoryId === 'fixture_added') {
			return HttpResponse.json({
				history: [
					{
						id: '2000000',
						messagesAdded: [
							{
								message: {
									id: 'm-new-1',
									threadId: 't-new-1',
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
	})
];
