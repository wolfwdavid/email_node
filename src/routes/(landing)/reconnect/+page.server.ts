import type { Actions, PageServerLoad } from './$types';
import { redirect, fail } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { getTokenStore } from '$lib/server/token-store';
import { unsealSession } from '$lib/server/crypto';

export const load: PageServerLoad = async ({ cookies }) => {
	// Try to read the prior account email from the still-set session cookie
	// (the disconnect/recovery flow clears the TokenStore record but the cookie
	//  may linger). If we find any record with privacyAcceptedAt > 0, we can
	//  skip the checkbox per D-11.
	const lastAccount = unsealSession(cookies.get('session_account'));
	let priorAccepted = false;
	let lastAccountEmail: string | null = null;
	if (lastAccount) {
		const store = await getTokenStore();
		const record = await store.load(lastAccount);
		if (record && record.privacyAcceptedAt > 0) {
			priorAccepted = true;
			lastAccountEmail = record.accountEmail;
		}
	}
	return { priorAccepted, lastAccountEmail };
};

export const actions: Actions = {
	accept: async ({ request, cookies }) => {
		const form = await request.formData();
		// If priorAccepted=true on load, the form may omit the checkbox; require it
		// ONLY if no prior acceptance.
		const submittedAccepted = form.get('privacy_accepted') === '1';
		const priorAccepted = form.get('prior_accepted') === '1';
		if (!submittedAccepted && !priorAccepted) {
			return fail(400, { message: 'Privacy acceptance required.' });
		}
		cookies.set('privacy_accepted_flow', '1', {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: !dev,
			maxAge: 600
		});
		throw redirect(303, '/api/auth/start');
	}
};
