import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
	BackoffController,
	BackoffExhaustedError,
	SCHEDULE_MS,
	MAX_ATTEMPTS,
	type BackoffState
} from './backoff';

beforeEach(() => {
	vi.useFakeTimers();
});

describe('BackoffController — SYNC-03 schedule', () => {
	it('emits delays of 1s/2s/4s/8s/60s across 5 consecutive waits', async () => {
		const c = new BackoffController();
		const states: BackoffState[] = [];
		c.subscribe((s) => states.push(s));

		for (let i = 0; i < 5; i++) {
			const p = c.wait();
			// Read the latest "backing_off" emission for this attempt.
			const last = states[states.length - 1];
			expect(last.status).toBe('backing_off');
			if (last.status === 'backing_off') {
				expect(last.delayMs).toBe(SCHEDULE_MS[i]);
				expect(last.attempt).toBe(i);
			}
			await vi.advanceTimersByTimeAsync(SCHEDULE_MS[i]);
			await p;
		}
	});

	it('throws BackoffExhaustedError on the 6th wait after 5 successful waits', async () => {
		const c = new BackoffController();
		for (let i = 0; i < MAX_ATTEMPTS; i++) {
			const p = c.wait();
			await vi.advanceTimersByTimeAsync(SCHEDULE_MS[i]);
			await p;
		}
		await expect(c.wait()).rejects.toBeInstanceOf(BackoffExhaustedError);
	});

	it('counter resets after exhaustion — next wait is back to 1s', async () => {
		const c = new BackoffController();
		for (let i = 0; i < MAX_ATTEMPTS; i++) {
			const p = c.wait();
			await vi.advanceTimersByTimeAsync(SCHEDULE_MS[i]);
			await p;
		}
		await expect(c.wait()).rejects.toBeInstanceOf(BackoffExhaustedError);

		const states: BackoffState[] = [];
		c.subscribe((s) => states.push(s));
		const p = c.wait();
		const last = states[states.length - 1];
		expect(last.status).toBe('backing_off');
		if (last.status === 'backing_off') expect(last.delayMs).toBe(1000);
		await vi.advanceTimersByTimeAsync(1000);
		await p;
	});

	it('honors Retry-After override regardless of attempt number', async () => {
		const c = new BackoffController();
		const states: BackoffState[] = [];
		c.subscribe((s) => states.push(s));

		const p = c.wait(30_000);
		const last = states[states.length - 1];
		expect(last.status).toBe('backing_off');
		if (last.status === 'backing_off') expect(last.delayMs).toBe(30_000);
		await vi.advanceTimersByTimeAsync(30_000);
		await p;
	});

	it('reset() clears the attempt counter', async () => {
		const c = new BackoffController();
		const p1 = c.wait();
		await vi.advanceTimersByTimeAsync(1000);
		await p1;
		c.reset();

		const states: BackoffState[] = [];
		c.subscribe((s) => states.push(s));
		const p2 = c.wait();
		const last = states[states.length - 1];
		if (last.status === 'backing_off') expect(last.delayMs).toBe(1000);
		await vi.advanceTimersByTimeAsync(1000);
		await p2;
	});

	it('subscribe fires initial state on subscribe + unsubscribes correctly', () => {
		const c = new BackoffController();
		const states: BackoffState[] = [];
		const unsub = c.subscribe((s) => states.push(s));
		expect(states).toHaveLength(1);
		expect(states[0]).toEqual({ status: 'idle' });
		unsub();
		// No further emissions after unsubscribe.
		const before = states.length;
		// Intentional bracket access to verify removal of the listener.
		(c as unknown as { emit: (s: BackoffState) => void }).emit({ status: 'idle' });
		expect(states.length).toBe(before);
	});
});
