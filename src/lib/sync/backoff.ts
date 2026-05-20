export type BackoffState =
	| { status: 'idle' }
	| { status: 'backing_off'; delayMs: number; retryAt: number; attempt: number };

type Listener = (state: BackoffState) => void;

export const SCHEDULE_MS = [1000, 2000, 4000, 8000, 60_000] as const;
export const MAX_ATTEMPTS = 5;

export class BackoffExhaustedError extends Error {
	constructor() {
		super('backoff_exhausted');
		this.name = 'BackoffExhaustedError';
	}
}

export class BackoffController {
	private attempt = 0;
	private state: BackoffState = { status: 'idle' };
	private listeners = new Set<Listener>();

	subscribe(fn: Listener): () => void {
		this.listeners.add(fn);
		fn(this.state);
		return () => {
			this.listeners.delete(fn);
		};
	}

	private emit(s: BackoffState) {
		this.state = s;
		for (const fn of this.listeners) fn(s);
	}

	/**
	 * Wait the scheduled delay (or retryAfterMs if provided as an override).
	 * Throws BackoffExhaustedError once attempts exceed MAX_ATTEMPTS — caller
	 * is expected to reset() on success or treat exhaustion as terminal.
	 */
	async wait(retryAfterMs?: number): Promise<void> {
		if (this.attempt >= MAX_ATTEMPTS) {
			this.attempt = 0;
			this.emit({ status: 'idle' });
			throw new BackoffExhaustedError();
		}
		const delayMs = retryAfterMs ?? SCHEDULE_MS[Math.min(this.attempt, SCHEDULE_MS.length - 1)];
		const retryAt = Date.now() + delayMs;
		this.emit({ status: 'backing_off', delayMs, attempt: this.attempt, retryAt });
		this.attempt++;
		await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
		this.emit({ status: 'idle' });
	}

	reset(): void {
		this.attempt = 0;
		this.emit({ status: 'idle' });
	}
}

// Module-level singleton — shared across the sync loop + chip subscription.
export const backoff = new BackoffController();
