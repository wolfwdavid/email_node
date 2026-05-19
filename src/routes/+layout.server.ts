import { error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ url, locals }) => {
	const expectedHost = new URL(env.OAUTH_REDIRECT_URI!).hostname;
	if (url.hostname !== expectedHost) {
		throw error(
			500,
			`Configured OAUTH_REDIRECT_URI host '${expectedHost}' does not match request host '${url.hostname}'`
		);
	}
	return {
		accountEmail: locals.accountEmail
	};
};
