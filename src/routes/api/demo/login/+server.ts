import { redirect, error } from '@sveltejs/kit';
import { dev } from '$app/environment';
import type { RequestHandler } from './$types';

// Dev-only one-click bypass. Sets the `e2e_account` cookie that hooks.server.ts
// honors when dev=true, then bounces into /universe?e2e=1 so the MSW browser
// worker takes over and feeds fixture Gmail data into the state machine.
// Production never reaches this code path — refuses with 404 if `dev` is false.
export const GET: RequestHandler = async ({ cookies }) => {
	if (!dev) throw error(404, 'Not found');

	cookies.set('e2e_account', 'demo@example.com', {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: false,
		maxAge: 60 * 60 * 24 * 7
	});

	throw redirect(303, '/universe?e2e=1');
};
