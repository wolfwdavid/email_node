import { error, json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getProfileHistoryId } from '$lib/server/gmail/profile';
import { InvalidGrantError } from '$lib/server/gmail/client';

/**
 * GET /api/sync/start
 * Returns baseline historyId for the connected account.
 * Auth: BLOCKER 7 Option B — reads event.locals.accountEmail set by hooks.server.ts
 * from the cookie session. The browser never passes the email along.
 */
export const GET: RequestHandler = async ({ locals }) => {
	const accountEmail = locals.accountEmail;
	if (!accountEmail) throw error(401, 'unauthenticated');
	try {
		const historyId = await getProfileHistoryId(accountEmail);
		return json({ historyId });
	} catch (err) {
		if (err instanceof InvalidGrantError) {
			throw redirect(303, '/reconnect');
		}
		throw err;
	}
};
