import { error, json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getAccessTokenFor,
	InvalidGrantError,
	withInvalidGrantRecovery
} from '$lib/server/gmail/client';
import { gmailBatchGet } from '$lib/server/gmail/batch-client';

// Upper bound per request: 10 upstream Gmail batch calls. The browser sends at
// most 50 ids during initial sync and one history page's worth when polling.
const MAX_IDS = 500;
// Ids are interpolated into the multipart sub-request line — URL-safe chars only.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * POST /api/gmail/batch-get
 * Body: { ids: string[] } — 1..MAX_IDS Gmail message ids, else 400
 * Returns BatchClientResult: { results, events }
 *
 * Uses getAccessTokenFor to get a fresh OAuth2 token, then hands it to
 * the multipart batch client which talks to /batch/gmail/v1 directly.
 */
export const POST: RequestHandler = async ({ locals, request }) => {
	const accountEmail = locals.accountEmail;
	if (!accountEmail) throw error(401, 'unauthenticated');

	const body = await request.json().catch(() => null);
	if (!body || !Array.isArray(body.ids) || body.ids.length === 0) {
		throw error(400, 'expected { ids: string[] }');
	}
	if (body.ids.length > MAX_IDS) throw error(400, `too many ids (max ${MAX_IDS})`);
	if (!body.ids.every((x: unknown) => typeof x === 'string' && ID_PATTERN.test(x))) {
		throw error(400, 'ids must be Gmail message id strings');
	}
	const ids: string[] = body.ids;

	try {
		const accessToken = await withInvalidGrantRecovery(accountEmail, () =>
			getAccessTokenFor(accountEmail)
		);
		const result = await withInvalidGrantRecovery(accountEmail, () =>
			gmailBatchGet(ids, accessToken)
		);
		return json(result);
	} catch (err) {
		if (err instanceof InvalidGrantError) throw redirect(303, '/reconnect');
		throw err;
	}
};
