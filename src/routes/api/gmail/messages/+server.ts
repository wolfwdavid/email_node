import { error, json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	gmailClientFor,
	InvalidGrantError,
	withInvalidGrantRecovery
} from '$lib/server/gmail/client';

/**
 * GET /api/gmail/messages?q=...&maxResults=...&pageToken=...&labelIds=...
 * Proxies gmail.users.messages.list for the connected account.
 * Default labelIds: ['INBOX']. Default q: 'newer_than:30d'.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	const accountEmail = locals.accountEmail;
	if (!accountEmail) throw error(401, 'unauthenticated');

	const q = url.searchParams.get('q') ?? 'newer_than:30d';
	const pageToken = url.searchParams.get('pageToken') ?? undefined;
	const maxResults = parseInt(url.searchParams.get('maxResults') ?? '500', 10);
	const labelIds = url.searchParams.getAll('labelIds');

	try {
		const gmail = await gmailClientFor(accountEmail);
		const resp = await withInvalidGrantRecovery(accountEmail, () =>
			gmail.users.messages.list({
				userId: 'me',
				q,
				maxResults,
				pageToken,
				labelIds: labelIds.length > 0 ? labelIds : ['INBOX']
			})
		);
		return json({
			messages: resp.data.messages ?? [],
			nextPageToken: resp.data.nextPageToken ?? null,
			resultSizeEstimate: resp.data.resultSizeEstimate ?? 0
		});
	} catch (err) {
		if (err instanceof InvalidGrantError) throw redirect(303, '/reconnect');
		throw err;
	}
};
