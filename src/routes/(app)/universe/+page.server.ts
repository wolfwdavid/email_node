import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';
import {
	gmailClientFor,
	InvalidGrantError,
	withInvalidGrantRecovery
} from '$lib/server/gmail/client';
import { listRecentThreadsMetadata } from '$lib/server/gmail/threads';
import { relativeDate } from '$lib/server/relativeDate';

export const load: PageServerLoad = async ({ locals }) => {
	// (app)/+layout.server.ts already redirected if accountEmail is null,
	// but TypeScript narrowing requires a check.
	const accountEmail = locals.accountEmail;
	if (!accountEmail) throw redirect(303, '/');

	try {
		const gmail = await gmailClientFor(accountEmail);
		const threads = await withInvalidGrantRecovery(accountEmail, () =>
			listRecentThreadsMetadata(gmail, 50)
		);
		const now = new Date();
		return {
			status: 'ok' as const,
			rows: threads.map((t) => ({
				threadId: t.threadId,
				from: t.from,
				subject: t.subject,
				relativeDate: relativeDate(t.date, now)
			}))
		};
	} catch (err) {
		if (err instanceof InvalidGrantError) {
			throw redirect(303, '/reconnect');
		}
		// SvelteKit's `redirect` throws — let those propagate.
		if (err && typeof err === 'object' && 'status' in err && 'location' in err) {
			throw err;
		}
		// D-16 Error state — surface a plain-language message to the page.
		return {
			status: 'error' as const,
			message: err instanceof Error ? err.message : 'Unknown error',
			rows: [] as Array<{ threadId: string; from: string; subject: string; relativeDate: string }>
		};
	}
};
