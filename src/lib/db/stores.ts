import { liveQuery, type Observable } from 'dexie';
import { fromStore, type Readable } from 'svelte/store';
import { db, type MessageRow } from './schema';

export interface SenderGroup {
	domain: string;
	threadCount: number;
	latestActivity: number;
	latestSubject: string;
	latestSenderDisplayName: string;
}

/**
 * Dexie 4's Observable.subscribe(next) returns a `Subscription` object
 * (`{ unsubscribe(): void }`), but Svelte 5's `Readable.subscribe()` MUST
 * return an `Unsubscriber` (`() => void`). The two are structurally
 * compatible but the runtime mismatch breaks Svelte's cleanup path —
 * `stop?.()` throws "stop is not a function" when fromStore unsubscribes.
 *
 * This wrapper adapts the contract: it exposes Svelte's `subscribe(fn)`
 * shape and returns a thunk that calls Dexie's `.unsubscribe()`.
 */
function asReadable<T>(o: Observable<T>): Readable<T> {
	return {
		subscribe: (run: (value: T) => void) => {
			const sub = o.subscribe(run);
			return () => sub.unsubscribe();
		}
	};
}

// ── Underlying liveQuery factories ─────────────────────────────────────────
// Exported separately so unit tests can subscribe to the Dexie Observable
// directly (the `fromStore` wrapper exposes `{ current }` which only resolves
// inside a Svelte effect-tracking context — see Pitfall #1 in 02-RESEARCH.md).
// Components consume the `fromStore`-wrapped versions below.

export function domainThreadsQuery(domain: string): Observable<MessageRow[]> {
	return liveQuery(() =>
		db.messages
			.where('[senderDomain+internalDate]')
			.between([domain, -Infinity], [domain, Infinity])
			.reverse()
			.toArray()
	);
}

export function senderGroupsQuery(): Observable<SenderGroup[]> {
	return liveQuery(async () => {
		const all = await db.messages.orderBy('internalDate').reverse().toArray();
		const map = new Map<string, SenderGroup>();
		for (const row of all) {
			const existing = map.get(row.senderDomain);
			if (!existing) {
				map.set(row.senderDomain, {
					domain: row.senderDomain,
					threadCount: 1,
					latestActivity: row.internalDate,
					latestSubject: row.subject,
					latestSenderDisplayName: row.senderDisplayName
				});
			} else {
				existing.threadCount++;
				// latestActivity already set by the first row seen (list is date-desc)
			}
		}
		return Array.from(map.values());
	});
}

export function syncStateQuery() {
	return liveQuery(() => db.syncState.get(1));
}

export function recentErrorsQuery(limit = 20) {
	return liveQuery(() => db.errors.orderBy('ts').reverse().limit(limit).toArray());
}

// ── Reactive store wrappers (consumed by .svelte components) ───────────────
// Pattern: fromStore(liveQuery(...)) — bridged through asReadable() for
// TypeScript's sake; the runtime composition is exactly fromStore + liveQuery.

/**
 * All threads for a given sender domain, most-recent first.
 * Backs the Phase 2 drawer (READ-01).
 *
 * Compound-index range query — O(log n + k) where k = rows for that domain.
 */
export function domainThreads(domain: string) {
	return fromStore(
		asReadable(
			liveQuery(() =>
				db.messages
					.where('[senderDomain+internalDate]')
					.between([domain, -Infinity], [domain, Infinity])
					.reverse()
					.toArray()
			)
		)
	);
}

/**
 * Materialized sender-group projection for the main /universe list.
 * Single liveQuery — reactive whenever any messages row changes.
 *
 * Implementation: full date-desc scan + first-occurrence-per-domain group.
 * At Phase 2 scale (≤2k rows) this is sub-5ms in JS.
 */
export function senderGroups() {
	return fromStore(
		asReadable(
			liveQuery(async () => {
				const all = await db.messages.orderBy('internalDate').reverse().toArray();
				const map = new Map<string, SenderGroup>();
				for (const row of all) {
					const existing = map.get(row.senderDomain);
					if (!existing) {
						map.set(row.senderDomain, {
							domain: row.senderDomain,
							threadCount: 1,
							latestActivity: row.internalDate,
							latestSubject: row.subject,
							latestSenderDisplayName: row.senderDisplayName
						});
					} else {
						existing.threadCount++;
					}
				}
				return Array.from(map.values());
			})
		)
	);
}

/**
 * Singleton sync-state row. Reactively reflects every batch checkpoint.
 */
export function syncStateStore() {
	return fromStore(asReadable(liveQuery(() => db.syncState.get(1))));
}

/**
 * Most-recent N errors for the chip flyout (default 20).
 */
export function recentErrors(limit = 20) {
	return fromStore(
		asReadable(liveQuery(() => db.errors.orderBy('ts').reverse().limit(limit).toArray()))
	);
}
