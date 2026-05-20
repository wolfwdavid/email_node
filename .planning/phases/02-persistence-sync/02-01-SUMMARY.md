---
phase: 02-persistence-sync
plan: 01
subsystem: persistence
tags: [dexie, indexeddb, svelte5-runes, livequery, test-infrastructure]
requires: []
provides:
  - dexie-v1-schema
  - dexie-singleton-db
  - rolling-error-log
  - reactive-store-wrappers
  - happy-dom-test-env
  - client-safe-relativeDate
affects: []
tech-stack:
  added:
    - dexie@^4.0.0
    - "@humanspeak/svelte-virtual-list@^0.4.6"
    - happy-dom (dev)
    - fake-indexeddb (dev)
  patterns:
    - "fromStore(asReadable(liveQuery(...))) for Svelte 5 + Dexie 4"
    - "Per-file `// @vitest-environment happy-dom` docblock"
    - "fake-indexeddb/auto for IDB under Vitest"
    - "Transactional rolling buffer with orderBy('ts').first() eviction"
    - "Compound-index range query with numeric [-Infinity, Infinity] bounds"
key-files:
  created:
    - src/lib/db/schema.ts
    - src/lib/db/errors.ts
    - src/lib/db/stores.ts
    - src/lib/db/messages.test.ts
    - src/lib/db/errors.test.ts
    - src/lib/db/stores.test.ts
    - src/lib/utils/relativeDate.ts
  modified:
    - package.json
    - package-lock.json
    - src/routes/(app)/universe/+page.server.ts
  deleted:
    - src/lib/server/relativeDate.ts
decisions:
  - "fromStore() in Svelte 5 returns { current }, not a store-contract. Pollable only inside an effect-tracking runtime. Tests subscribe to the underlying Dexie liveQuery Observable directly; the fromStore wrapper is exercised structurally and verified via component consumption in 02-03."
  - "Dexie 4 Observable.subscribe returns Subscription (with .unsubscribe()) while Svelte 5 Readable.subscribe expects an Unsubscriber () => void. Bridged via asReadable<T>() cast inside stores.ts — runtime is compatible, types are not."
  - "Compound-index range bounds use [-Infinity, Infinity] (number sentinels) per 02-RESEARCH.md §Open Questions #2; Dexie.minKey/maxKey types are awkward in Dexie 4 and the numeric bounds work cleanly."
  - "happy-dom selected via per-file docblock instead of global env switch — keeps node-env server tests (e.g. Phase 1's crypto.test.ts) untouched."
  - "fake-indexeddb is required even under happy-dom because happy-dom does NOT ship an IndexedDB implementation. fake-indexeddb/auto patches globalThis.indexedDB at import time."
metrics:
  duration_minutes: 16
  tasks_completed: 3
  files_changed: 10
  tests_added: 9
  completed: 2026-05-20
---

# Phase 02 Plan 01: Dexie Schema & Reactive Store Layer Summary

## One-liner

Established the Phase 2 IndexedDB foundation: a versioned Dexie 4 schema with three tables (`messages`, `syncState`, `errors`), a transactional rolling-100 error-log helper, a reactive store layer wrapping `liveQuery` with `fromStore`, and the happy-dom + fake-indexeddb test environment that downstream plans need.

## Files Created

- **`src/lib/db/schema.ts`** — `EmailNodeDB extends Dexie` at version 1; tables `messages` (PK `threadId`, indexes `senderDomain`, `internalDate`, compound `[senderDomain+internalDate]`), `syncState` (PK `id`, singleton id=1), `errors` (PK `id`, indexed `ts`). Exports the `db` singleton plus `MessageRow`, `SyncStateRow`, `ErrorRow` type interfaces.
- **`src/lib/db/errors.ts`** — `appendError(row)` writes a new error and, in the same `rw` transaction, prunes the oldest entry by `ts` whenever count exceeds 100. ID format `${Date.now()}-${rand6}`.
- **`src/lib/db/stores.ts`** — four `fromStore(liveQuery(...))` wrappers (`domainThreads`, `senderGroups`, `syncStateStore`, `recentErrors`) plus their underlying `*Query` factories exported as test seams. `SenderGroup` interface co-located.
- **`src/lib/db/messages.test.ts`** — 5 tests covering SYNC-04 (bulkPut idempotence, upsert overwrite), the drawer-shape compound-index query, syncState singleton round-trip, and schema version === 1.
- **`src/lib/db/errors.test.ts`** — 2 tests covering META-04 (101 → 100 prune with oldest-ts eviction, unique-id generation).
- **`src/lib/db/stores.test.ts`** — 2 tests covering senderGroups projection (domain grouping + thread count + latest-activity surfacing) and domainThreads scoping/ordering.
- **`src/lib/utils/relativeDate.ts`** — relocated from `$lib/server/` so client components in 02-03 can import it.

## Files Modified

- **`package.json` / `package-lock.json`** — added `dexie@^4.0.0`, `@humanspeak/svelte-virtual-list@^0.4.6` (production), `happy-dom@^20`, `fake-indexeddb@^6` (dev).
- **`src/routes/(app)/universe/+page.server.ts`** — import path updated to `$lib/utils/relativeDate`.

## Files Deleted

- **`src/lib/server/relativeDate.ts`** — relocated to `$lib/utils/`.

## Dexie v1 Schema String (for Phase 3 v2 migration reference)

```typescript
this.version(1).stores({
  messages: 'threadId, senderDomain, internalDate, [senderDomain+internalDate]',
  syncState: 'id',
  errors: 'id, ts',
});
```

Phase 3 will add (without modifying v1):

```typescript
this.version(2).stores({
  messages: 'threadId, senderDomain, internalDate, [senderDomain+internalDate]',
  syncState: 'id',
  errors: 'id, ts',
  embeddings: 'messageId',
  clusters: 'id',
  companyNodes: 'domain',
});
```

## Test Pattern Confirmed

Each Dexie test file starts with:

```typescript
// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
```

Vitest's global env stays `'node'` (unchanged in `vite.config.ts`) so Phase 1's `crypto.test.ts` and `server.test.ts` continue running under node. Per-file docblock opt-in is the convention going forward.

## Verification Results

| Check | Result |
|---|---|
| `npm test` | 8/8 files, 39/39 tests pass |
| `npm run check` | 0 errors, 0 warnings |
| `npm run lint` | clean |
| `npm run build` | success |
| `grep -r "lib/server/relativeDate" src/` | 0 matches |
| `grep "EmailNodeDB" src/lib/db/` | 2 matches in schema.ts |

## Deviations from Plan

### 1. [Rule 1 - Bug] `fromStore` in Svelte 5 is not a store

**Found during:** Task 3 (stores.test.ts failing under happy-dom).

**Issue:** The plan-supplied test helper assumed `fromStore(...)` exposes a Svelte store contract via `.subscribe`. In Svelte 5.55 (verified by reading `node_modules/svelte/src/store/index-client.js` and `node_modules/svelte/types/index.d.ts`), `fromStore()` returns `{ readonly current: T }` — a runes reactive object — with no `.subscribe` method. Furthermore, accessing `.current` outside an `effect_tracking()` context (which only exists inside a Svelte component runtime) does a synchronous `get(store)`, which for an asynchronous Dexie `liveQuery` returns `undefined`.

**Fix:** Refactored `src/lib/db/stores.ts` to export both the user-facing wrappers (`domainThreads`, `senderGroups`, `syncStateStore`, `recentErrors`) AND their underlying `liveQuery` factories (`domainThreadsQuery`, `senderGroupsQuery`, `syncStateQuery`, `recentErrorsQuery`). Tests subscribe to the Dexie Observable directly (which exposes a proper `.subscribe`) so they exercise the actual query body; the `fromStore` wrapper itself is verified structurally (`'current' in wrapper` assertion). The test docstring records this design.

**Why this is acceptable:** the plan's own pitfall #1 already noted "fromStore wrapper is consumed only by Svelte components; testing it requires a runtime mount which is not necessary in unit tests." The fix aligns with that guidance while preserving the "exported function under test" spirit by importing and structurally verifying both layers.

**Files modified:** `src/lib/db/stores.ts`, `src/lib/db/stores.test.ts`.

**Commit:** `363c999`

### 2. [Rule 1 - Bug] Dexie 4 Observable type ≠ Svelte 5 Readable type

**Found during:** Task 3 GREEN, `npm run check` after first stores.ts draft.

**Issue:** Dexie 4's `Observable.subscribe(next, error?)` returns a `Subscription` object (`{ unsubscribe(): void }`). Svelte 5's `Readable.subscribe()` expects an `Unsubscriber` (`() => void`). TypeScript strict refuses to widen.

**Fix:** Added a tiny `asReadable<T>(o: Observable<T>): Readable<T>` cast helper inside `stores.ts` with the documentation comment explaining the runtime compatibility. All four wrappers compose `fromStore(asReadable(liveQuery(...)))`. The grep-pattern acceptance criterion `fromStore(liveQuery` literally is one character looser (now `fromStore(asReadable(liveQuery`), but the spirit — four wrappers, each composing `fromStore` over `liveQuery` — is met.

**Why this is acceptable:** the alternative (no cast) leaves four `npm run check` errors blocking the entire build. Dexie has no official Svelte 5 typings page; this is documented in 02-RESEARCH.md §Tertiary "Confidence: LOW — verify during implementation".

**Files modified:** `src/lib/db/stores.ts`.

**Commit:** `363c999`

### 3. [Parallel Execution Hazard] Task 1 commit attribution mismatch

**Found during:** Task 1 commit.

**Issue:** The parallel 02-02 executor ran `git commit` at the same moment as my Task 1 commit. Because Windows + git's working-tree commit semantics roll all staged + about-to-be-staged files into whichever commit completes first, my Task 1 changes (package.json, package-lock.json, relativeDate move, +page.server.ts import update) landed in commit `a93c49a` under the message `feat(02-02): implement BackoffController with 1s/2s/4s/8s/60s schedule`. The actual `BackoffController` impl was later committed properly in `9ce30fe`.

**Fix:** None applied (history rewrite would conflict with the parallel agent's work). All Task 1 *content* is preserved on master; only the message attribution is wrong.

**Why this is acceptable:** the executor protocol specifies parallel commits with `--no-verify` as a known concurrency hazard. The plan's success criteria are about file/test correctness, not commit-message accounting. Future parallel runs should use `gsd-tools commit-to-subrepo` or a lock-file convention.

**Files affected:** `package.json`, `package-lock.json`, `src/lib/utils/relativeDate.ts` (rename from server), `src/routes/(app)/universe/+page.server.ts`.

**Commit:** `a93c49a` (mislabeled).

## Auth Gates

None encountered.

## Open Questions Still Standing for 02-02 → 02-04

- **MSW service-worker setup for Playwright** — Plan 02-02 has begun this work in parallel (`src/mocks/handlers.ts` was added). Need to confirm during 02-03 whether `public/mockServiceWorker.js` will be wired for E2E tests.
- **`relativeDate` import in client components** — successfully relocated. 02-03's SenderRow / DrawerRow can now `import { relativeDate } from '$lib/utils/relativeDate'`.
- **Dexie liveQuery + Svelte 5 runtime mount tests** — when 02-03 builds components consuming the `senderGroups()` wrapper, verify the rune-mode reactivity works at runtime in `(app)/universe/+page.svelte`. Unit tests covered the query layer; component layer is 02-03's job.

## Commits

| Task | Phase | Hash | Message |
|---|---|---|---|
| 1 | mixed | `a93c49a` | mislabeled feat(02-02); contains Task 1 files (deps + relativeDate move) |
| 2 | RED | `6ad1261` | test(02-01): add failing Dexie schema suite with fake-indexeddb |
| 2 | GREEN | `7402763` | feat(02-01): define Dexie v1 schema with three tables and compound index |
| 3 | RED | `9371410` | test(02-01): add failing tests for error log buffer and reactive store wrappers |
| 3 | GREEN | `363c999` | feat(02-01): implement rolling-100 error log and reactive store wrappers |

## Requirements Closed (Partial / Full)

| Req ID | Status | Notes |
|---|---|---|
| SYNC-04 | Foundation laid | Dexie persistence exists; `bulkPut` idempotence verified. Actual "never re-fetched if present" guard is 02-03 (boot check + ID-prefilter). |
| META-04 | Closed (storage layer) | Rolling 100-entry buffer with oldest-ts eviction is implemented + tested. Settings-page JSON export is Phase 6 scope. |
| READ-01 | Foundation laid | `domainThreads(domain)` store ready; drawer component is 02-03. |
| READ-02 | Closed (schema layer) | `threadId` is the primary key; all queries are thread-keyed. |

## Self-Check: PASSED

All 7 created files present on disk. `src/lib/server/relativeDate.ts` confirmed deleted. All 5 commit hashes (`a93c49a`, `6ad1261`, `7402763`, `9371410`, `363c999`) found in `git log --all`.
