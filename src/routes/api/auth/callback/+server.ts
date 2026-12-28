import type { RequestHandler } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { google } from 'googleapis';
import { makeOAuth2Client } from '$lib/server/oauth/client';
import { getTokenStore } from '$lib/server/token-store';
import { sealSession, SESSION_MAX_AGE_S } from '$lib/server/crypto';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const oauthError = url.searchParams.get('error');
	const code = url.searchParams.get('code');
	const stateFromGoogle = url.searchParams.get('state');
	const stateFromCookie = cookies.get('oauth_state');
	const codeVerifier = cookies.get('oauth_pkce_verifier');

	// Always clear flow cookies first.
	cookies.delete('oauth_state', { path: '/api/auth/callback' });
	cookies.delete('oauth_pkce_verifier', { path: '/api/auth/callback' });

	if (oauthError) {
		// User denied consent or Google rejected the request.
		throw redirect(303, `/?oauth_error=${encodeURIComponent(oauthError)}`);
	}
	if (!code || !stateFromGoogle || !stateFromCookie || !codeVerifier) {
		console.error('[oauth/callback] missing params', {
			hasCode: !!code,
			hasStateFromGoogle: !!stateFromGoogle,
			hasStateFromCookie: !!stateFromCookie,
			hasCodeVerifier: !!codeVerifier,
			searchParams: Array.from(url.searchParams.keys())
		});
		throw error(400, 'OAuth callback missing required params');
	}
	if (stateFromGoogle !== stateFromCookie) {
		throw error(400, 'OAuth state mismatch (possible CSRF)');
	}

	const oauth2Client = makeOAuth2Client();
	const { tokens } = await oauth2Client.getToken({ code, codeVerifier });

	if (!tokens.refresh_token) {
		// Possible if Google skipped consent (prompt=consent should prevent this; defensive).
		throw error(
			500,
			'Google did not return a refresh_token. Visit https://myaccount.google.com/permissions, revoke the app, and try again.'
		);
	}
	oauth2Client.setCredentials(tokens);

	// Identify the connected account.
	const userinfo = await google.oauth2('v2').userinfo.get({ auth: oauth2Client });
	const accountEmail = userinfo.data.email;
	if (!accountEmail) throw error(500, 'Google userinfo missing email');

	const store = await getTokenStore();
	await store.save({
		refreshToken: tokens.refresh_token,
		accountEmail,
		grantedScopes: (tokens.scope ?? '').split(' ').filter(Boolean),
		createdAt: Date.now(),
		lastRefreshedAt: Date.now(),
		privacyAcceptedAt: Date.now() // D-06: bind acceptance to this token record
	});

	// Set the session cookie — the account email, sealed so the client cannot forge it.
	cookies.set('session_account', sealSession(accountEmail), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: !dev,
		maxAge: SESSION_MAX_AGE_S
	});

	// D-12: no interim screen — list rendering IS the confirmation.
	throw redirect(303, '/universe');
};
