import { error, json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	gmailClientFor,
	InvalidGrantError,
	withInvalidGrantRecovery
} from '$lib/server/gmail/client';

/**
 * GET /api/gmail/history?startHistoryId=...
 * Proxies gmail.users.history.list for the connected account.
 *
 * Auth: BLOCKER 7 Option B — reads event.locals.accountEmail set by hooks.server.ts
 * from the cookie session. The browser never sees access/refresh tokens.
 *
 * SYNC-07 contract: Gmail returns 404 when `startHistoryId` is older than its
 * retention window (~7 days). This route forwards that 404 verbatim so the
 * browser-side state machine can trigger the recent-window re-sync fallback
 * (see src/lib/sync/incremental-poll.ts handleHistoryFallback).
 *
 * Response shape:
 *   200: { history: HistoryEntry[], historyId: string, nextPageToken: string | null }
 *   400: missing startHistoryId
 *   401: unauthenticated
 *   404: history_expired (forwarded from Gmail)
 *
 * Note on Gmail's historyTypes enum: the documented request values are the
 * singular `messageAdded`, `messageDeleted`, `labelAdded`, `labelRemoved`. The
 * response uses plural `messagesAdded` / `labelsAdded` / `labelsRemoved` keys —
 * which is what our applyHistoryDeltas HistoryEntry shape consumes.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const accountEmail = locals.accountEmail;
	if (!accountEmail) throw error(401, 'unauthenticated');

	const startHistoryId = url.searchParams.get('startHistoryId');
	if (!startHistoryId) throw error(400, 'missing startHistoryId');

	try {
		const gmail = await gmailClientFor(accountEmail);
		const resp = await withInvalidGrantRecovery(accountEmail, () =>
			gmail.users.history.list({
				userId: 'me',
				startHistoryId,
				historyTypes: ['messageAdded', 'labelAdded', 'labelRemoved']
			})
		);
		return json({
			history: resp.data.history ?? [],
			historyId: resp.data.historyId ?? startHistoryId,
			nextPageToken: resp.data.nextPageToken ?? null
		});
	} catch (err) {
		if (err instanceof InvalidGrantError) throw redirect(303, '/reconnect');
		// Forward Gmail 404 verbatim so the browser-side state machine sees it as 404.
		const errAny = err as { code?: number; status?: number; response?: { status?: number } };
		const status = errAny.code ?? errAny.status ?? errAny.response?.status;
		if (status === 404) {
			throw error(404, 'history_expired');
		}
		throw err;
	}
};
