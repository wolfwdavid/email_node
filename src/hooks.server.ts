import type { ServerInit, Handle } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { assertEnv } from '$lib/server/env';
import { initTokenStore } from '$lib/server/token-store';

export const init: ServerInit = async () => {
	assertEnv();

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

	await initTokenStore();
};

export const handle: Handle = async ({ event, resolve }) => {
	event.locals.accountEmail = event.cookies.get('session_account') ?? null;
	// privacyAcceptedThisFlow is set per-flow by the landing form action (Plan 01-03).
	// Default false; the form action re-reads the cookie set by the landing POST.
	event.locals.privacyAcceptedThisFlow = event.cookies.get('privacy_accepted_flow') === '1';
	return resolve(event);
};
