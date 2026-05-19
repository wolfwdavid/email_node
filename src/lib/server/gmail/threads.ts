import type { gmail_v1 } from 'googleapis';

export interface ThreadRow {
	threadId: string;
	from: string;
	subject: string;
	date: Date;
}

export async function listRecentThreadsMetadata(
	gmail: gmail_v1.Gmail,
	count = 50
): Promise<ThreadRow[]> {
	const list = await gmail.users.threads.list({
		userId: 'me',
		maxResults: count,
		labelIds: ['INBOX']
	});
	const ids = (list.data.threads ?? []).map((t) => t.id).filter((id): id is string => Boolean(id));

	const threads = await Promise.all(
		ids.map((id) =>
			gmail.users.threads.get({
				userId: 'me',
				id,
				format: 'metadata',
				metadataHeaders: ['From', 'Subject', 'Date']
			})
		)
	);

	return threads.map((r) => {
		const firstMessage = r.data.messages?.[0];
		const headers = firstMessage?.payload?.headers ?? [];
		const find = (name: string) =>
			headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
		const internalDateStr = firstMessage?.internalDate ?? '0';
		const dateHeader = find('Date');
		const parsedDate = dateHeader ? new Date(dateHeader) : new Date(Number(internalDateStr));
		return {
			threadId: r.data.id ?? '',
			from: find('From'),
			subject: find('Subject'),
			date: parsedDate
		};
	});
}
