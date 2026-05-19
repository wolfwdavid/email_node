import type { Actions } from './$types';
import { redirect, fail } from '@sveltejs/kit';
import { dev } from '$app/environment';

export const actions: Actions = {
	accept: async ({ request, cookies }) => {
		const form = await request.formData();
		const accepted = form.get('privacy_accepted') === '1';
		if (!accepted) {
			return fail(400, { message: 'Privacy acceptance required.' });
		}
		cookies.set('privacy_accepted_flow', '1', {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			secure: !dev,
			maxAge: 600 // 10-minute single-flow window
		});
		throw redirect(303, '/api/auth/start');
	}
};
