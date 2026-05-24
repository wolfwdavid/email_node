import type { GmailMessageResource } from '$lib/server/gmail/batch-client';
import type { MessageRow } from '$lib/db/schema';

function findHeader(meta: GmailMessageResource, name: string): string {
	const headers = meta.payload?.headers ?? [];
	const h = headers.find((x) => x.name?.toLowerCase() === name.toLowerCase());
	return h?.value ?? '';
}

function parseFromHeader(from: string): { senderDomain: string; senderDisplayName: string } {
	if (!from) return { senderDomain: '(unknown)', senderDisplayName: '(no sender)' };
	// Format A: "Name <user@domain>"
	// Format B: "user@domain"
	const angleMatch = from.match(/^(.*?)\s*<([^>]+)>\s*$/);
	const email = angleMatch ? angleMatch[2].trim() : from.trim();
	const displayNameRaw = angleMatch ? angleMatch[1].trim().replace(/^["']|["']$/g, '') : email;
	const atIdx = email.lastIndexOf('@');
	const senderDomain = atIdx >= 0 ? email.slice(atIdx + 1).toLowerCase() : '(unknown)';
	const senderDisplayName = displayNameRaw || email;
	return { senderDomain, senderDisplayName };
}

/**
 * Pure transform from Gmail message resource to our Dexie row shape.
 * Throws if `id` or `threadId` is missing.
 */
export function parseGmailMessageToRow(meta: GmailMessageResource): MessageRow {
	if (!meta.id || !meta.threadId) {
		throw new Error('parseGmailMessageToRow: missing id or threadId');
	}
	const from = findHeader(meta, 'From');
	const subject = findHeader(meta, 'Subject');
	const { senderDomain, senderDisplayName } = parseFromHeader(from);
	const labelIds = meta.labelIds ?? [];
	const internalDate = meta.internalDate ? parseInt(meta.internalDate, 10) : 0;
	return {
		threadId: meta.threadId,
		messageId: meta.id,
		senderDomain,
		senderDisplayName,
		subject,
		snippet: meta.snippet ?? '',
		internalDate,
		labelIds,
		isRead: !labelIds.includes('UNREAD'),
		isStarred: labelIds.includes('STARRED')
	};
}
