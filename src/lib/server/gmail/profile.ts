import { gmailClientFor, withInvalidGrantRecovery } from './client';

/**
 * Returns Gmail's current historyId baseline as a string.
 * Called once during initial sync boot (Plan 02-03's /api/sync/start).
 *
 * Pitfall 8: historyId is a string in the Gmail REST API; cast/track as
 * string through the entire stack to avoid silent number-vs-string bugs.
 */
export async function getProfileHistoryId(accountEmail: string): Promise<string> {
	const gmail = await gmailClientFor(accountEmail);
	const resp = await withInvalidGrantRecovery(accountEmail, () =>
		gmail.users.getProfile({ userId: 'me' })
	);
	const historyId = resp.data.historyId;
	if (!historyId) throw new Error('getProfile returned no historyId');
	return String(historyId);
}
