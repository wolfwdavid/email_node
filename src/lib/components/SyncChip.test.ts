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
		// backoff.wait emits 'backing_off' immediately, then schedules a setTimeout
		// for the requested delay and emits 'idle' after. Use a moderate delay so
		// the chip has time to render the active state, then await the wait to
		// complete before the test ends (avoids dangling timers across tests).
		const waitPromise = backoff.wait(150);
		// Give Svelte's reactivity one tick to flush the subscriber update.
		await new Promise((r) => setTimeout(r, 30));
		const chip = getByTestId('sync-chip');
		expect(chip.textContent).toContain('rate limited');
		expect(chip.className).toContain('amber');
		// Wait for the backoff to naturally complete so the next test sees a
		// fully reset controller (beforeEach also calls backoff.reset()).
		await waitPromise;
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

	it('shows "history expired" text when last error is history_fallback and phase=fetching_recent', async () => {
		await db.errors.put({
			id: 'h1',
			ts: Date.now(),
			severity: 'warn',
			kind: 'history_fallback',
			message: 'expired',
			context: { historyId: 'old' }
		});
		await db.syncState.put({
			id: 1,
			phase: 'fetching_recent',
			historyId: null,
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
		const { getByTestId } = render(SyncChip);
		await flushLiveQuery();
		expect(getByTestId('sync-chip').textContent).toContain('history expired');
	});
});
