import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { Auth } from 'googleapis';
import { makeOAuth2Client, GMAIL_SCOPES } from '$lib/server/oauth/client';
import { generateCodeVerifier, generateCodeChallenge, generateState } from '$lib/server/oauth/pkce';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	// META-01 server-side gate (Pitfall 8): refuse if landing page hasn't recorded acceptance.
	if (!locals.privacyAcceptedThisFlow) {
		throw redirect(303, '/?need_privacy=1');
	}

	const oauth2Client = makeOAuth2Client();
	const codeVerifier = generateCodeVerifier();
	const codeChallenge = generateCodeChallenge(codeVerifier);
	const state = generateState();

	const url = oauth2Client.generateAuthUrl({
		access_type: 'offline', // → refresh_token
		prompt: 'consent', // forces refresh_token re-issue (resolved discretion)
		scope: GMAIL_SCOPES as unknown as string[],
		code_challenge: codeChallenge,
		code_challenge_method: Auth.CodeChallengeMethod.S256,
		state,
		include_granted_scopes: false
	});

	// PKCE + state cookies — scoped to callback path, HttpOnly, sameSite=lax (NOT strict;
	// strict blocks the cross-site callback from accounts.google.com).
	cookies.set('oauth_pkce_verifier', codeVerifier, {
		path: '/api/auth/callback',
		httpOnly: true,
		sameSite: 'lax',
		secure: !dev,
		maxAge: 600
	});
	cookies.set('oauth_state', state, {
		path: '/api/auth/callback',
		httpOnly: true,
		sameSite: 'lax',
		secure: !dev,
		maxAge: 600
	});

	// Consume the privacy-acceptance flag — it's single-use.
	cookies.delete('privacy_accepted_flow', { path: '/' });

	throw redirect(302, url);
};
