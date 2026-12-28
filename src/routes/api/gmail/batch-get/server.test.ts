import { describe, it, expect, vi, beforeEach } from 'vitest';

const { gmailBatchGet } = vi.hoisted(() => ({
	gmailBatchGet: vi.fn(async () => ({ results: [], events: [] }))
}));
vi.mock('$lib/server/gmail/batch-client', () => ({ gmailBatchGet }));
vi.mock('$lib/server/gmail/client', () => ({
	getAccessTokenFor: async () => 'test-access-token',
	InvalidGrantError: class InvalidGrantError extends Error {},
	withInvalidGrantRecovery: (_account: string, fn: () => unknown) => fn()
}));

import { POST } from './+server';

/** Call the handler; return the Response status, or the status of a thrown HttpError. */
async function post(body: unknown, accountEmail: string | null = 'u@x.com') {
	const event = {
		locals: { accountEmail },
		request: new Request('http://localhost/api/gmail/batch-get', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	};
	try {
		return (await POST(event as never)).status;
	} catch (e: unknown) {
		const status = (e as { status?: number }).status;
		if (status) return status;
		throw e;
	}
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);

beforeEach(() => {
	gmailBatchGet.mockClear();
});

describe('POST /api/gmail/batch-get — input validation', () => {
	it('accepts the maximum number of ids', async () => {
		expect(await post({ ids: ids(500) })).toBe(200);
		expect(gmailBatchGet).toHaveBeenCalledWith(ids(500), 'test-access-token');
	});

	it('rejects more than the maximum number of ids with 400', async () => {
		expect(await post({ ids: ids(501) })).toBe(400);
		expect(gmailBatchGet).not.toHaveBeenCalled();
	});

	it('rejects non-string ids with 400', async () => {
		expect(await post({ ids: ['abc', 123] })).toBe(400);
		expect(await post({ ids: [null] })).toBe(400);
		expect(await post({ ids: [{ id: 'abc' }] })).toBe(400);
		expect(gmailBatchGet).not.toHaveBeenCalled();
	});

	it('rejects ids that are not URL-safe message ids with 400', async () => {
		expect(await post({ ids: [''] })).toBe(400);
		expect(await post({ ids: ['abc\r\nGET /gmail/v1/users/me/profile'] })).toBe(400);
		expect(await post({ ids: ['../labels'] })).toBe(400);
		expect(gmailBatchGet).not.toHaveBeenCalled();
	});

	it('still rejects a missing or empty ids array with 400', async () => {
		expect(await post({})).toBe(400);
		expect(await post({ ids: [] })).toBe(400);
	});

	it('still requires a session', async () => {
		expect(await post({ ids: ids(1) }, null)).toBe(401);
	});
});
