import { setupWorker } from 'msw/browser';
import { handlers as gmailHandlers } from './handlers';
import { http, HttpResponse } from 'msw';
import { fixture30dMessages, fixture30dMetadata } from './fixtures/messages';

/**
 * Browser-side MSW worker — registered in (app)/+layout.svelte when the URL
 * contains ?e2e=1. Intercepts the in-app proxy routes the state machine
 * fetches (`/api/sync/start`, `/api/gmail/messages`, `/api/gmail/batch-get`)
 * AND the underlying Gmail surfaces (from src/mocks/handlers.ts) so even
 * the SvelteKit server-side proxy returns mocked data during E2E.
 */
const inAppHandlers = [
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

export const worker = setupWorker(...inAppHandlers, ...gmailHandlers);
