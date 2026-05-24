import type { PageServerLoad } from './$types';
import { redirect } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ locals }) => {
	// (app)/+layout.server.ts already redirects unauthenticated users.
	// This page is now client-rendered off Dexie; nothing to fetch on the server.
	if (!locals.accountEmail) throw redirect(303, '/');
	return {};
};
