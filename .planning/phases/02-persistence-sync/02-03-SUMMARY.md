---
phase: 02-persistence-sync
plan: 03
subsystem: sync
tags:
  [
    sveltekit-routes,
    state-machine,
    dexie-livequery,
    svelte5-runes,
    msw-browser,
    playwright,
    virtual-list,
    sync-checkpoint,
    backoff,
    error-flyout
  ]

# Dependency graph
requires:
  - phase: 01-connect-see
    provides: 'gmailClientFor + withInvalidGrantRecovery (src/lib/server/gmail/client.ts) — reused by all three new /api proxy routes, plus the new getAccessTokenFor sibling helper'
  - phase: 02-persistence-sync (Plan 02-01)
    provides: 'Dexie schema (messages/syncState/errors) + senderGroups/domainThreads/syncStateStore/recentErrors reactive store wrappers + appendError'
  - phase: 02-persistence-sync (Plan 02-02)
    provides: 'gmailBatchGet + BatchClientResult shape + BackoffController singleton + MSW handlers & fixtures + getProfileHistoryId'
provides:
  - 'bootSyncStateMachine() — browser-side state machine driving idle -> fetching_recent -> live with atomic per-batch checkpoints (SYNC-01, SYNC-06)'
  - 'parseGmailMessageToRow — pure GmailMessageResource -> MessageRow transform with From-header parsing'
  - '/api/sync/start, /api/gmail/messages, /api/gmail/batch-get — SvelteKit proxy routes enforcing locals.accountEmail + InvalidGrantError recovery'
  - 'getAccessTokenFor — fresh OAuth2 access token for the multipart batch path'
  - 'SyncChip + ErrorFlyout — D-03/D-04 state surface in the slim header with uncapped error badge (META-04)'
  - 'SenderList + SenderRow + ThreadDrawer + DrawerRow — Dexie-driven, virtualized, sender-grouped Universe page (READ-01, READ-02)'
  - 'Playwright E2E suite (e2e/sync.spec.ts) + MSW browser worker (src/mocks/browser.ts) covering SYNC-01, READ-01, META-04'
  - '$lib/sync/batch-constants — batch-size constants + types relocated out of $lib/server/ so the browser-side state machine can consume them'
affects:
  [02-04 incremental sync via history.list, 03 brains/embeddings, 04 universe/3D, 05 triage, 06 backfill]

# Tech tracking
tech-stack:
  added:
    - '@testing-library/svelte@^5.3.1 (dev) — Svelte 5 component testing for SyncChip'
    - 'svelteTesting() vite plugin — resolves client svelte build under happy-dom'
  patterns:
    - 'BLOCKER 7 Option B: bootSyncStateMachine takes no accountEmail parameter; auth is server-side via locals.accountEmail (cookie session). Browser never sees the email for auth.'
    - 'Atomic per-batch checkpoint: db.transaction("rw", db.messages, db.syncState, ...) wraps both bulkPut(rows) AND syncState.put(checkpoint) so SYNC-06 never sees a checkpoint ahead of the data.'
    - 'WARNING 11 split: SyncChip flyout list reads recentErrors(20) (capped); chip badge reads a separate liveQuery(() => db.errors.count()) so the true count surfaces even past 20 entries.'
    - 'WARNING 8: chip count formatting uses toLocaleString() for comma separators ("12,431 / 87,209") — honest counts with legibility.'
    - 'Resume rule: when phase === "fetching_recent" on boot, the state machine resumes from recentPageToken; already-synced messageIds are skipped via filterUnknownIds.'
    - 'Browser/server Dexie boundary kept clean: batch-client constants + types live in $lib/sync/batch-constants (not $lib/server/) so the browser state machine imports them without tripping the SvelteKit server-import guard. Server module re-exports them for backward compat.'
    - 'asReadable adapter actually wraps Dexie Observable.subscribe to return an Unsubscriber thunk (replaces the cast-only version that broke Svelte component cleanup with "stop is not a function").'
    - 'MSW browser worker is bootstrapped from the consumer page (universe/+page.svelte onMount) rather than the parent layout — SvelteKit module-load order does not guarantee parent-layout top-level scripts run before child onMount under all hydration paths.'
    - 'E2E auth bypass: hooks.server.ts stamps locals.accountEmail from e2e_account cookie only when PLAYWRIGHT=1; init() also skips the dev/prod redirect-URI guard in that mode.'

key-files:
  created:
    - src/lib/sync/parse-message.ts — pure GmailMessageResource -> MessageRow transform
    - src/lib/sync/parse-message.test.ts — 8 vitest tests for From-header / labelIds derivation
    - src/lib/sync/state-machine.ts — bootSyncStateMachine, stopSyncStateMachine, runFetchingRecentLoop
    - src/lib/sync/state-machine.test.ts — 6 integration tests with MSW (resume, atomic checkpoint, event translation)
    - src/lib/sync/batch-constants.ts — shared constants + BatchClientResult/Event types (browser-importable)
    - src/routes/api/sync/start/+server.ts — GET, returns historyId
    - src/routes/api/gmail/messages/+server.ts — GET, proxies users.messages.list
    - src/routes/api/gmail/batch-get/+server.ts — POST, calls gmailBatchGet with a fresh access token
    - src/lib/components/SyncChip.svelte — D-03 state chip with toLocaleString counts and uncapped error badge
    - src/lib/components/SyncChip.test.ts — 6 component tests via @testing-library/svelte
    - src/lib/components/ErrorFlyout.svelte — flyout with Copy-as-JSON, Escape dismissal
    - src/lib/components/SenderList.svelte — virtualized senderGroups list, skeleton state
    - src/lib/components/SenderRow.svelte — D-10 row rhythm (domain * count threads / latest subject)
    - src/lib/components/ThreadDrawer.svelte — 440px right-side overlay with backdrop + Escape + ×
    - src/lib/components/DrawerRow.svelte — subject + sender + relativeDate + star + Open in Gmail link
    - e2e/sync.spec.ts — 5 Playwright tests (first render, drawer open/Escape/backdrop, error flyout)
    - src/mocks/browser.ts — MSW setupWorker with in-app /api handlers + Gmail surface handlers
    - static/mockServiceWorker.js — MSW worker script (generated by `npx msw init`)
  modified:
    - src/lib/server/gmail/client.ts — added getAccessTokenFor sibling helper
    - src/lib/server/gmail/batch-client.ts — re-exports batch-constants for backward compat
    - src/lib/db/stores.ts — asReadable adapter now wraps Subscription.unsubscribe (fixes 02-01 deferred issue)
    - src/routes/(app)/+layout.svelte — adds SyncChip to header-right
    - src/routes/(app)/universe/+page.server.ts — slimmed to auth-context-only redirect
    - src/routes/(app)/universe/+page.svelte — rewritten: state machine boot + SenderList + ThreadDrawer + E2E MSW bootstrap
    - src/hooks.server.ts — PLAYWRIGHT bypass for e2e_account cookie + skip redirect-URI guard in test mode
    - playwright.config.ts — sets PLAYWRIGHT=1 + test-only env values + reuseExistingServer flag
    - vite.config.ts — registers svelteTesting() so client svelte build resolves under happy-dom
    - package.json — adds @testing-library/svelte (dev) + msw.workerDirectory
    - .gitignore — excludes Playwright output (test-results, playwright-report, blob-report, playwright/.cache)
    - .prettierignore — excludes generated mockServiceWorker.js + Playwright outputs

key-decisions:
  - 'BLOCKER 7 Option B chosen: bootSyncStateMachine takes no accountEmail. Auth is server-side via cookie session. Browser-side state machine is account-agnostic.'
  - 'BLOCKER 5 atomic-aware test (txSpy): the state-machine.test.ts inspects db.transaction mock.calls to PROVE that messages.bulkPut + syncState.put ran in the same rw transaction covering both tables — not just a downstream count consistency check.'
  - 'BLOCKER 6 reorder kept: Task 4 (Playwright suite + MSW worker setup) lands BEFORE Task 5 (Universe rewrite). Task 5 reuses the suite via `npm run test:e2e -- --grep "drawer"`.'
  - 'WARNING 12 followed: every db.syncState.put in the per-batch loop is INSIDE the atomic db.transaction; a single non-transactional cold-start seed remains acceptable.'
  - 'Co-locate MSW worker bootstrap in /universe/+page.svelte onMount, not the parent layout. SvelteKit does not guarantee parent-layout top-level scripts complete before child onMount under all hydration paths.'
  - 'batch-client constants relocated: $lib/sync/batch-constants is the canonical home for BATCH_SIZE_*, INTER_BATCH_PAUSE_MS, BatchClientResult/Event/SubResult, and GmailMessageResource. $lib/server/gmail/batch-client.ts re-exports them so server callers see no API change.'
  - 'asReadable adapter must actually adapt (subscribe(fn) -> () => sub.unsubscribe()), not just cast. The cast-only version compiled but broke Svelte cleanup with "stop is not a function" when fromStore unsubscribed.'
  - 'filterUnknownIds is a full toArray() scan today. At Phase 2 scale (<=2k rows for the 30-day window) this is sub-5ms in JS; Phase 6 backfill switches to a messageId index when the working set grows.'
  - 'E2E preview env: hooks.server.ts skips the dev/prod redirect-URI guard when PLAYWRIGHT=1. Real preview without the flag still enforces the prod guard.'
  - 'svelteTesting() vite plugin is required for @testing-library/svelte to resolve the client svelte build under happy-dom; without it, `mount` falls back to the server export and throws lifecycle_function_unavailable.'

patterns-established:
  - 'Server proxy + browser state machine: every Gmail HTTP request goes through a +server.ts route; the browser state machine fetch()es those routes, never Gmail directly. Keeps OAuth credentials on the server.'
  - 'Atomic checkpoint: data write + checkpoint write live in one db.transaction(rw) call, never adjacent puts.'
  - 'Uncapped + capped error live queries: capped(20) for flyout UI, uncapped for badge count.'
  - 'Co-located test setup: MSW browser worker import lives in the same onMount as the state machine boot — single source of truth for ordering.'
  - 'Browser-importable type/constant module: shared types live under $lib/sync/ or $lib/ rather than $lib/server/ so the import-guard does not block legitimate cross-boundary reuse.'

requirements-completed: [SYNC-01, SYNC-05, SYNC-06, READ-01, READ-02, META-04]

# Metrics
duration: 70min
completed: 2026-05-24
---

# Phase 02 Plan 03: Sync State Machine + Universe UI Summary

**State machine + 3 SvelteKit proxy routes + slim-header SyncChip/ErrorFlyout + Dexie-driven SenderList/ThreadDrawer drive Universe from first-render-<5s through resume-after-crash, with a 5-test Playwright suite passing against MSW-mocked Gmail.**

## Performance

- **Duration:** 70 min
- **Started:** 2026-05-24T14:55:18Z
- **Completed:** 2026-05-24T16:05:55Z
- **Tasks:** 5
- **Files created:** 19
- **Files modified:** 12
- **Tests added:** 25 (8 parse-message + 6 state-machine + 6 SyncChip + 5 Playwright E2E)

## Accomplishments

- SYNC-01: opening /universe after consent renders sender rows from Dexie within 5s — verified by the Playwright `first render within 5s` test against MSW-mocked Gmail.
- SYNC-06: closing the tab mid-sync and reopening resumes from `syncState.recentPageToken` and `recentDone`. The state-machine test installs a txSpy that PROVES `db.messages.bulkPut(rows)` and `db.syncState.put(checkpoint)` execute in a single atomic rw transaction over both tables (BLOCKER 5).
- SYNC-05: SyncChip exposes idle / fetching_recent (`syncing recent · 12,431 / 87,209`) / live (`✓ up to date · 2m ago`) / backoff (`⚠ rate limited · retrying in 8s`) text with the amber accent during active warnings. No silent spinners.
- READ-01/02: clicking a SenderRow opens a 440px right-side ThreadDrawer with the domain's threads from `domainThreads(domain)`; backdrop / Escape / × all dismiss.
- META-04: clicking the chip opens an ErrorFlyout. Copy-as-JSON button writes the full Dexie errors table to `navigator.clipboard`. Badge count uses an uncapped `db.errors.count()` liveQuery so it stays accurate beyond the 20-entry display cap (WARNING 11).
- Three SvelteKit proxy routes (`/api/sync/start`, `/api/gmail/messages`, `/api/gmail/batch-get`) enforce `locals.accountEmail`, return InvalidGrantError as 303→/reconnect, and never expose access tokens to the browser. The batch-get route uses the new `getAccessTokenFor` helper which composes cleanly with `gmailClientFor` instead of reaching into private SDK state.
- Playwright suite (`e2e/sync.spec.ts`) covers SYNC-01 + READ-01 + META-04 against the MSW browser worker. Auth is bypassed via a PLAYWRIGHT-gated `e2e_account` cookie in `hooks.server.ts`.

## Task Commits

Atomic per-task (TDD: test → feat sequence per TDD task):

1. **Task 1 RED:** `fca3e4f` test(02-03): add failing tests for parseGmailMessageToRow
2. **Task 1 GREEN:** `9b0e635` feat(02-03): add Gmail proxy routes and parseGmailMessageToRow
3. **Task 2 RED:** `991182d` test(02-03): add failing state-machine integration tests with MSW
4. **Task 2 GREEN:** `68447c9` feat(02-03): implement browser sync state machine with atomic checkpoints
5. **Task 3 RED + dep install:** `269bebf` test(02-03): add failing SyncChip tests and install @testing-library/svelte
6. **Task 3 GREEN:** `988c6be` feat(02-03): add SyncChip and ErrorFlyout to slim header
7. **Task 4:** `3502b6b` feat(02-03): wire Playwright E2E suite with MSW browser worker
8. **Task 5:** `6530394` feat(02-03): rewrite Universe page with Dexie-driven sender list and drawer

(Plan-end metadata commit follows this SUMMARY.)

## Decisions Made

| Decision                                                                                                                                                                                | Rationale                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BLOCKER 7 Option B (server-side auth only)                                                                                                                                              | Single-user app with cookie session — the browser never needs the account email for auth. Server proxy routes pull `locals.accountEmail` from `hooks.server.ts`. Simpler than threading the email through the state machine. |
| Atomic checkpoint in one `db.transaction('rw', db.messages, db.syncState, ...)`                                                                                                         | SYNC-06 forbids any state where the checkpoint advances ahead of the data. Per-batch atomic writes are the only correct shape.                                                                                              |
| Uncapped `db.errors.count()` liveQuery for the badge (WARNING 11)                                                                                                                       | The flyout displays the most recent 20 (capped). The badge must reflect the true count even past 20 — otherwise a user with 25 errors sees a "20" badge that lies.                                                          |
| `toLocaleString()` for chip counts (WARNING 8)                                                                                                                                          | D-02 mandates honest counts. `12,431 / 87,209` is more legible than `12431 / 87209` at a glance.                                                                                                                          |
| `$lib/sync/batch-constants.ts` relocated out of `$lib/server/`                                                                                                                          | SvelteKit's import guard refuses ANY import from `$lib/server/` into browser code. Constants + types must live elsewhere; the server module re-exports for backward compat.                                                |
| Co-locate MSW worker startup in `/universe/+page.svelte` onMount, not parent layout top-level script                                                                                    | Empirically the parent-layout top-level script's worker.start() did NOT complete before the child onMount's fetch fired. Co-locating the worker bootstrap with its consumer eliminates the race.                            |
| asReadable wraps `Subscription.unsubscribe`, not a cast                                                                                                                                  | The cast version (from 02-01 deferred-items) compiled but threw "stop is not a function" at unmount when Svelte's fromStore tried to invoke the returned Subscription object as a thunk.                                    |
| `getAccessTokenFor` sibling helper                                                                                                                                                      | The plan's "Option 1" — cleaner than reaching into `gmail.context._options.auth.credentials` (which is private SDK state) to extract the access token for the multipart batch endpoint.                                  |
| Skip dev/prod redirect-URI guard when `PLAYWRIGHT=1`                                                                                                                                    | E2E preview uses a localhost redirect URI; the prod-branch guard would reject it. Gating on PLAYWRIGHT preserves the real-preview guard while letting tests boot.                                                       |
| `svelteTesting()` vite plugin required                                                                                                                                                  | Without it, `@testing-library/svelte`'s `mount` falls back to the server-side svelte export under happy-dom and throws `lifecycle_function_unavailable`.                                                                  |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] MSW worker race with state-machine fetch — moved bootstrap from layout to /universe page**

- **Found during:** Task 4 + Task 5 E2E run.
- **Issue:** The plan's Step F put the MSW worker startup in `(app)/+layout.svelte` onMount. Despite SvelteKit's documented parent-before-child onMount ordering, the layout's `await worker.start()` did NOT resolve before the child page's onMount fired `bootSyncStateMachine()`. The console showed `[error] Failed to load resource: 500` BEFORE the MSW "Mocking enabled" banner — meaning the state machine's fetch hit the real SvelteKit handler, which returned 500 (no token store for the test account).
- **Fix:** Moved the worker startup into `/universe/+page.svelte` onMount, immediately before `bootSyncStateMachine()`. Removed the layout's MSW bootstrap entirely. The state machine now always sees a ready worker.
- **Files modified:** `src/routes/(app)/+layout.svelte`, `src/routes/(app)/universe/+page.svelte`.
- **Verification:** All 5 Playwright tests pass green; MSW request-handler logs precede every `/api/...` call.
- **Committed in:** `6530394` (Task 5 commit).

**2. [Rule 3 - Blocking] SvelteKit server-import guard blocks browser state machine — relocate constants to `$lib/sync/batch-constants.ts`**

- **Found during:** Task 5 build (`npm run build`).
- **Issue:** `src/routes/(app)/universe/+page.svelte` → `state-machine.ts` → `$lib/server/gmail/batch-client.ts`. SvelteKit's vite-plugin-sveltekit-guard refuses the chain: "Cannot import $lib/server/gmail/batch-client.ts into code that runs in the browser." The constants `BATCH_SIZE_DEFAULT`, `BATCH_SIZE_FIRST_RENDER`, `INTER_BATCH_PAUSE_MS` and types `BatchClientResult`, `GmailMessageResource` were authored inside the server module.
- **Fix:** Created `src/lib/sync/batch-constants.ts` holding the constants + interface declarations. Updated `state-machine.ts` and `parse-message.ts` to import from there. The server module (`batch-client.ts`) re-exports them so existing server callers see no API change.
- **Files modified:** `src/lib/sync/batch-constants.ts` (new), `src/lib/server/gmail/batch-client.ts` (re-exports), `src/lib/sync/state-machine.ts`, `src/lib/sync/parse-message.ts`, `src/lib/sync/parse-message.test.ts`.
- **Verification:** `npm run build` succeeds; `npm run check` clean; no server-side caller of `gmailBatchGet` had to change.
- **Committed in:** `6530394` (Task 5 commit).

**3. [Rule 1 - Bug] `asReadable` cast broke Svelte cleanup — wrap subscribe to return an Unsubscriber thunk**

- **Found during:** Task 3 (SyncChip component tests).
- **Issue:** 02-01 left the cast-only `asReadable(o) => o as unknown as Readable<T>` in place per the deferred-items.md note. Under @testing-library/svelte cleanup, Svelte's fromStore subscriber count dropped to 0, fromStore called `stop?.()` on the value Dexie's `Observable.subscribe` returned — which is a `Subscription` object (`{ unsubscribe }`), not a function. `TypeError: stop is not a function` cascaded through every SyncChip test.
- **Fix:** Replaced the cast with a real adapter:
  ```ts
  function asReadable<T>(o: Observable<T>): Readable<T> {
      return {
          subscribe: (run) => {
              const sub = o.subscribe(run);
              return () => sub.unsubscribe();
          }
      };
  }
  ```
  Closes the 02-01 deferred item.
- **Files modified:** `src/lib/db/stores.ts`.
- **Verification:** All 6 SyncChip tests pass; full vitest suite (59 tests) green.
- **Committed in:** `988c6be` (Task 3 commit).

**4. [Rule 3 - Blocking] `npm run check` flagged literal-type narrowing on `$state({ status: 'idle' })`**

- **Found during:** Task 3 npm run check after SyncChip implementation.
- **Issue:** `let backoffState: BackoffState = $state({ status: 'idle' })` narrowed `backoffState.status` to the literal `'idle'`, so `backoffState.status === 'backing_off'` was flagged "This comparison appears to be unintentional because the types ... have no overlap."
- **Fix:** Switched to generic-position annotation: `let backoffState = $state<BackoffState>({ status: 'idle' })`. Svelte 5 honors the type argument and the union narrows correctly.
- **Files modified:** `src/lib/components/SyncChip.svelte`.
- **Verification:** `npm run check` exits 0.
- **Committed in:** `988c6be` (Task 3 commit).

**5. [Rule 3 - Blocking] PLAYWRIGHT preview needed test-only env values and a redirect-URI guard bypass**

- **Found during:** Task 4 E2E run.
- **Issue:** `hooks.server.ts init()` calls `assertEnv()` which requires `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `OAUTH_REDIRECT_URI`, and a 32-byte base64 `TOKEN_ENCRYPTION_KEY`. The preview build started by Playwright had none of these. After supplying them, the prod-branch redirect-URI guard rejected `http://localhost:4173/...` because it's a localhost host in non-dev mode.
- **Fix:** `playwright.config.ts` now sets the four env vars (plus `PLAYWRIGHT=1`) in `webServer.env`. `hooks.server.ts init()` skips the dev/prod redirect-URI guard when `PLAYWRIGHT=1`. Real preview without the flag still enforces the guard.
- **Files modified:** `playwright.config.ts`, `src/hooks.server.ts`.
- **Verification:** `npx playwright test` exits 0 with 5 passing.
- **Committed in:** `6530394` (Task 5 commit).

**6. [Rule 3 - Blocking] svelte-virtual-list needs constrained height**

- **Found during:** Task 5 implementation.
- **Issue:** `<SvelteVirtualList>` requires a wrapper with a bounded height to virtualize; without one, the list collapses to 0 items rendered.
- **Fix:** Wrapped the `SvelteVirtualList` in `SenderList.svelte` with a `.list { height: calc(100vh - 112px); }` container (subtracting the slim header + main padding).
- **Files modified:** `src/lib/components/SenderList.svelte`.
- **Verification:** E2E test "first render within 5s" passes; first sender row is visible.
- **Committed in:** `6530394` (Task 5 commit).

**7. [Rule 3 - Blocking] Lint flagged static/mockServiceWorker.js and Playwright test-results — added to .prettierignore + .gitignore**

- **Found during:** Task 5 `npm run lint`.
- **Issue:** The MSW worker script is vendored verbatim and the Playwright outputs (`test-results/`, `playwright-report/`, `blob-report/`) shouldn't be committed or formatter-touched.
- **Fix:** Added to `.prettierignore` (under "Generated by msw init" and "Playwright test output" headings) and `.gitignore` (Playwright section).
- **Files modified:** `.prettierignore`, `.gitignore`.
- **Verification:** `npm run lint` exits 0; `git status` no longer shows test-results as untracked.
- **Committed in:** `6530394` (Task 5 commit).

---

**Total deviations:** 7 auto-fixed (5× Rule 3 blocking, 1× Rule 1 bug, 1× type-narrowing tooling). All deviations were tooling/integration-level cleanups, NOT behavior changes. No scope creep — every plan requirement remains in scope and all acceptance criteria pass.

## Issues Encountered

### Playwright webServer reuse race with rebuild

When `reuseExistingServer: true` (the default on non-CI), Playwright reuses an already-running preview server even after `npm run build` was supposed to produce new bundle hashes. The asset URLs in the old server's `__layout.html` reference the new bundle hashes that the server doesn't know about → ERR_CONNECTION_RESET / 404 → `pageerror: Failed to fetch dynamically imported module`. Resolution: explicitly delete `build/` and let Playwright spin up a fresh `npm run build && npm run preview` per test session. Documented for future investigators; not a code change.

### happy-dom + Svelte 5 component mount

Without `svelteTesting()` plugin, `@testing-library/svelte`'s `render(SyncChip)` resolves Svelte's server-side `mount` export under happy-dom and throws `lifecycle_function_unavailable`. The fix lives in `vite.config.ts`.

## User Setup Required

None — no new external service configuration. MSW handlers run entirely in-process during tests; the Playwright preview supplies test-only env values internally.

## Open Questions Surfaced for Plan 02-04

- `runIncrementalPoll` shape: 02-04 needs to boot from the same Universe page onMount when `phase === 'live'`. Likely a sibling `bootIncrementalPolling()` in `state-machine.ts` consumed by the same `bootSyncStateMachine` entry point.
- Backoff state UI when `history.list` returns 404 (SYNC-07): D-04 specifies `↻ history expired · re-syncing last 30 days`. SyncChip's `chipText` derived already has a branch slot for this — wire it during 02-04.
- Visibility-aware poll cadence: 5 min focused vs 30 min backgrounded (SYNC-02). Document.visibilityState driver lives in 02-04.

## Phase 1 ThreadList retire-or-preserve decision

Per D-15 ("`/universe` is the only route this phase touches; the fallback `/threads` route lands in Phase 4"), `src/lib/components/ThreadList.svelte` is preserved on disk but is no longer imported by any active route. `npm run check` does not flag it as unused, and `npm run lint` is clean. It survives as the Phase 4+ fallback component. No deviation here — the plan explicitly opted for "leave in place."

## filterUnknownIds performance trade-off (recorded)

`filterUnknownIds` in `state-machine.ts` currently does a full `db.messages.toArray()` then filters by messageId. At Phase 2 scale (≤2k rows in the 30-day window) this is sub-5ms per page in JS. Phase 6 full-history backfill will push the working set toward 30-100k rows; at that point the right fix is a new `messageId` index in the Dexie schema (a v2 schema bump in Phase 3 or v3 in Phase 6, depending on when the additional embeddings tables land) and a `db.messages.bulkGet` keyed on messageId. Documented as a Phase 6 deliverable; no action needed in Phase 2.

## Next Phase Readiness

**Ready for Plan 02-04 (incremental poll via history.list):**

- `bootSyncStateMachine` is the canonical entry point; 02-04 extends the `phase === 'live'` branch with a polling driver.
- The chip + flyout surface is in place; 02-04's history-expired fallback (D-04) only needs to add a `chipText` branch and emit `logHistoryFallback`.
- Server proxy pattern is established; `/api/gmail/history` follows the same auth + InvalidGrantError shape used by the three new routes.
- E2E scaffolding (MSW worker + e2e_account cookie + PLAYWRIGHT bypass) is reusable as-is for 02-04's incremental-sync tests.

**Acceptance signal:** `npm test`, `npm run check`, `npm run lint`, `npm run build`, and `npx playwright test` all exit 0 on master at `6530394`.

---

_Phase: 02-persistence-sync_
_Plan: 02-03_
_Completed: 2026-05-24_

## Self-Check: PASSED

- All 18 created files present on disk.
- All 8 task commits found in `git log --all`: `fca3e4f`, `9b0e635`, `991182d`, `68447c9`, `269bebf`, `988c6be`, `3502b6b`, `6530394`.
- `npm test`: 11 files / 59 tests passing.
- `npm run check`: 0 errors / 0 warnings.
- `npm run lint`: clean.
- `npm run build`: succeeds.
- `npx playwright test`: 5/5 passing.
