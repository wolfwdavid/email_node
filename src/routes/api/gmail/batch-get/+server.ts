import { error, json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getAccessTokenFor,
	InvalidGrantError,
	withInvalidGrantRecovery
} from '$lib/server/gmail/client';
import { gmailBatchGet } from '$lib/server/gmail/batch-client';

/**
 * POST /api/gmail/batch-get
 * Body: { ids: string[] }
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
	const ids: string[] = body.ids.filter((x: unknown): x is string => typeof x === 'string');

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
