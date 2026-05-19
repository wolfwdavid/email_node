import { google } from 'googleapis';
import { getEnv } from '$lib/server/env';

export const GMAIL_SCOPES = [
	'https://www.googleapis.com/auth/gmail.modify',
	'https://www.googleapis.com/auth/userinfo.email'
] as const;

export function makeOAuth2Client() {
	const env = getEnv();
	return new google.auth.OAuth2(
		env.GOOGLE_OAUTH_CLIENT_ID,
		env.GOOGLE_OAUTH_CLIENT_SECRET,
		env.OAUTH_REDIRECT_URI
	);
}
