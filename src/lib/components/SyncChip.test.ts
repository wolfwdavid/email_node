// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { render, fireEvent } from '@testing-library/svelte';
import { db } from '$lib/db/schema';
import { backoff } from '$lib/sync/backoff';
import SyncChip from './SyncChip.svelte';

beforeEach(async () => {
	await db.syncState.clear();
	await db.errors.clear();
	backoff.reset();
});

async function flushLiveQuery() {
	// Give Dexie's liveQuery one tick to emit.
	await new Promise((r) => setTimeout(r, 80));
}

describe('SyncChip — SYNC-05 state text', () => {
	it('renders with no status text in idle state', async () => {
		const { getByTestId } = render(SyncChip);
		await flushLiveQuery();
		const chip = getByTestId('sync-chip');
		expect(chip.textContent?.trim()).toBe('');
	});

	it('shows exact counts during fetching_recent with comma-separated locale formatting (WARNING 8)', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'fetching_recent',
			historyId: null,
			recentPageToken: null,
			recentDone: 12431,
			recentTotal: 87209,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		const { getByTestId } = render(SyncChip);
		await flushLiveQuery();
		expect(getByTestId('sync-chip').textContent).toContain('12,431 / 87,209');
		expect(getByTestId('sync-chip').textContent).toContain('syncing recent');
	});

	it('shows "?" when recentTotal is unknown', async () => {
		await db.syncState.put({
			id: 1,
			phase: 'fetching_recent',
			historyId: null,
			recentPageToken: null,
			recentDone: 5,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		const { getByTestId } = render(SyncChip);
		await flushLiveQuery();
		expect(getByTestId('sync-chip').textContent).toContain('syncing recent · 5 / ?');
	});

	it('shows "rate limited" + amber accent during backoff', async () => {
		const { getByTestId } = render(SyncChip);
		await flushLiveQuery();
		// Trigger backoff state via the singleton; bypass the wait by emitting directly.
		// We can't easily call backoff.wait() because it schedules a timer.
		// Use the internal emit path by waiting on a no-op promise.
		void backoff.wait(50); // schedules; chip subscribes and reflects
		await flushLiveQuery();
		const chip = getByTestId('sync-chip');
		expect(chip.textContent).toContain('rate limited');
		expect(chip.className).toContain('amber');
	});

	it('shows badge with error count when log non-empty and not in backoff', async () => {
		await db.errors.bulkPut([
			{ id: 'a', ts: 1, severity: 'warn', kind: 'backoff', message: 'x', context: {} },
			{ id: 'b', ts: 2, severity: 'warn', kind: 'backoff', message: 'y', context: {} }
		]);
		const { getByTestId } = render(SyncChip);
		await flushLiveQuery();
		const badge = getByTestId('chip-badge');
		expect(badge.textContent).toBe('2');
	});

	it('clicking chip toggles error flyout', async () => {
		await db.errors.bulkPut([
			{ id: 'a', ts: 1, severity: 'warn', kind: 'backoff', message: 'x', context: {} }
		]);
		const { getByTestId, queryByTestId } = render(SyncChip);
		await flushLiveQuery();
		expect(queryByTestId('error-flyout')).toBeNull();
		await fireEvent.click(getByTestId('sync-chip'));
		await flushLiveQuery();
		expect(queryByTestId('error-flyout')).toBeTruthy();
	});
});
