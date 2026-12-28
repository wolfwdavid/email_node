import type { ServerInit, Handle } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { assertEnv } from '$lib/server/env';
import { unsealSession } from '$lib/server/crypto';
import { initTokenStore } from '$lib/server/token-store';

export const init: ServerInit = async () => {
	assertEnv();

	// PLAYWRIGHT mode is the E2E preview build — skip the dev/prod redirect
	// guard because the test fixture uses a localhost redirect under preview.
	if (process.env.PLAYWRIGHT !== '1') {
		const redirectHost = new URL(env.OAUTH_REDIRECT_URI!).hostname;
		if (dev) {
			if (redirectHost !== 'localhost' && redirectHost !== '127.0.0.1') {
				throw new Error(`[boot] DEV expects localhost redirect; got host=${redirectHost}`);
			}
		} else {
			if (redirectHost === 'localhost' || redirectHost === '127.0.0.1') {
				throw new Error(`[boot] PROD must not use localhost redirect; got host=${redirectHost}`);
			}
		}
	}

	await initTokenStore();
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.accountEmail = unsealSession(event.cookies.get('session_account'));
	// privacyAcceptedThisFlow is set per-flow by the landing form action (Plan 01-03).
	// Default false; the form action re-reads the cookie set by the landing POST.
	event.locals.privacyAcceptedThisFlow = event.cookies.get('privacy_accepted_flow') === '1';

	// E2E/demo bypass — honored under Playwright OR in dev. Stamps
	// locals.accountEmail from the `e2e_account` cookie so the (app) route
	// group's auth check passes without going through a real OAuth flow.
	// The MSW browser worker (loaded by (app)/universe/+page.svelte when
	// ?e2e=1) intercepts all Gmail API calls and returns fixture data.
	// Production is unaffected because `dev` is false there.
	if ((process.env.PLAYWRIGHT === '1' || dev) && !event.locals.accountEmail) {
		const e2eCookie = event.cookies.get('e2e_account');
		if (e2eCookie) event.locals.accountEmail = e2eCookie;
	}

	return resolve(event);
};
