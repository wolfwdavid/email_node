import { describe, it, expect } from 'vitest';
import { parseGmailMessageToRow } from './parse-message';
import type { GmailMessageResource } from '$lib/server/gmail/batch-client';

function meta(
	headers: Record<string, string>,
	overrides: Partial<GmailMessageResource> = {}
): GmailMessageResource {
	return {
		id: 'm1',
		threadId: 't1',
		labelIds: ['INBOX'],
		snippet: 'hi',
		internalDate: '1700000000000',
		payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) },
		...overrides
	};
}

describe('parseGmailMessageToRow', () => {
	it('extracts senderDomain and senderDisplayName from "Name <email>" format', () => {
		const r = parseGmailMessageToRow(meta({ From: 'Stripe Receipts <noreply@stripe.com>' }));
		expect(r.senderDomain).toBe('stripe.com');
		expect(r.senderDisplayName).toBe('Stripe Receipts');
	});

	it('handles bare-email From', () => {
		const r = parseGmailMessageToRow(meta({ From: 'noreply@stripe.com' }));
		expect(r.senderDomain).toBe('stripe.com');
		expect(r.senderDisplayName).toBe('noreply@stripe.com');
	});

	it('falls back to (unknown) when From is missing', () => {
		const r = parseGmailMessageToRow(meta({}));
		expect(r.senderDomain).toBe('(unknown)');
	});

	it('derives isRead and isStarred from labelIds', () => {
		const r = parseGmailMessageToRow(
			meta({ From: 'a@b.com' }, { labelIds: ['INBOX', 'UNREAD', 'STARRED'] })
		);
		expect(r.isRead).toBe(false);
		expect(r.isStarred).toBe(true);
	});

	it('parses internalDate string to number', () => {
		const r = parseGmailMessageToRow(meta({ From: 'a@b.com' }));
		expect(r.internalDate).toBe(1700000000000);
	});

	it('throws when id or threadId is missing', () => {
		expect(() => parseGmailMessageToRow({ id: '', threadId: 't' } as never)).toThrow();
	});

	it('subject defaults to empty string when missing', () => {
		const r = parseGmailMessageToRow(meta({ From: 'a@b.com' }));
		expect(r.subject).toBe('');
	});

	it('extracts subject when present', () => {
		const r = parseGmailMessageToRow(meta({ From: 'a@b.com', Subject: 'Hello world' }));
		expect(r.subject).toBe('Hello world');
	});
});
