import type { ServerInit, Handle } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { assertEnv } from '$lib/server/env';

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
	// Task 2 will add: await initTokenStore();
};

export const handle: Handle = async ({ event, resolve }) => {
	// Task 2 wires accountEmail + privacyAcceptedThisFlow into event.locals here.
	event.locals.accountEmail = null;
	event.locals.privacyAcceptedThisFlow = false;
	return resolve(event);
};
