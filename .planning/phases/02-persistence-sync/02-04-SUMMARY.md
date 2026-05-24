---
phase: 02-persistence-sync
plan: 04
subsystem: sync
tags:
  [
    incremental-poll,
    history-list,
    visibility-aware-cadence,
    history-fallback,
    dexie-livequery,
    msw-handlers,
    playwright,
    state-machine,
    chip-recovery-state,
    sync-07
  ]

# Dependency graph
requires:
  - phase: 02-persistence-sync (Plan 02-01)
    provides: 'Dexie schema (messages/syncState/errors), reactive store wrappers, appendError'
  - phase: 02-persistence-sync (Plan 02-02)
    provides: 'BatchClientResult/Event types, /batch/gmail/v1 backoff client, MSW handlers (now extended)'
  - phase: 02-persistence-sync (Plan 02-03)
    provides: 'bootSyncStateMachine + transitionToLive (now extended), /api/sync/start + /api/gmail/batch-get proxy routes, SyncChip + ErrorFlyout, Playwright E2E scaffolding, parseGmailMessageToRow'
provides:
  - 'applyHistoryDeltas — pure history.list response -> Dexie label-update transform; surfaces messagesAdded refs for caller batch-fetch'
  - 'scheduleNextPoll / runIncrementalPoll / stopIncrementalPoll — visibility-aware (5min visible / 30min hidden) poll lifecycle with overlap protection'
  - '/api/gmail/history — SvelteKit proxy that forwards Gmail 404 verbatim so the browser-side state machine can trigger the SYNC-07 fallback'
  - 'history-fallback chip surface — SyncChip "↻ history expired · re-syncing last 30 days" copy driven by the most-recent errors row (no schema bump)'
  - 'state-machine integration — transitionToLive() + live-branch boot now call scheduleNextPoll(); stopSyncStateMachine() cancels poll timers + removes visibilitychange handler'
  - 'MSW browser worker extension — /api/gmail/history handler (404 for expired_id, empty delta otherwise) so E2E paths do not fall through to the real proxy'
  - 'window.__emailNodeDb / __emailNodeRunIncrementalPoll test-mode hooks for E2E poll-triggering'
affects: [03 brains/embeddings, 06 backfill (full-history sync extends live-state cadence)]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - 'Fire-and-forget bootSyncStateMachine in handleHistoryFallback so the chip surfaces the "history expired" recovery state before the recent-window re-sync starts wiping it. Await would let the inline re-sync complete in microseconds and the chip would never get to render the fallback signal.'
    - 'Visibility-aware poll cadence via document.visibilityState + visibilitychange handler. scheduleNextPoll is idempotent and is itself the visibilitychange listener — flipping focus cancels the pending timer and reschedules with the new cadence in one call.'
    - 'Poll overlap protection via an inFlight guard read in the setTimeout callback; the next poll is scheduled in the finally block so a slow poll cannot stack on top of itself.'
    - 'Dynamic import("./state-machine") inside handleHistoryFallback breaks the circular dep (state-machine imports scheduleNextPoll; incremental-poll needs to call bootSyncStateMachine). The cycle is module-load-only; both modules finish loading before either calls the other.'
    - 'history-fallback chip surface uses the most-recent error log entry (kind === "history_fallback") AND phase === "fetching_recent" as the visual marker. No transient flag was added to syncState — keeps the Dexie schema at v1 and preserves the v2 bump for Phase 3 (embeddings/clusters/companyNodes).'
    - 'Gmail history.list request param uses Gmail-documented singular enum values (messageAdded, labelAdded, labelRemoved) while the response keys remain plural (messagesAdded, labelsAdded, labelsRemoved) — applyHistoryDeltas consumes the plural response shape.'

key-files:
  created:
    - src/lib/sync/apply-history.ts — applyHistoryDeltas pure helper + HistoryEntry / HistoryListResponse / ApplyHistoryResult types
    - src/lib/sync/apply-history.test.ts — 7 contract tests (labels add/remove, messagesAdded surfacing, unknown-thread no-op, finalHistoryId echo, messagesDeleted ignored)
    - src/lib/sync/incremental-poll.ts — scheduleNextPoll / runIncrementalPoll / stopIncrementalPoll + handleHistoryFallback + POLL_INTERVAL_FOCUSED_MS / HIDDEN_MS constants
    - src/lib/sync/incremental-poll.test.ts — 7 tests (visibility cadence, visibilitychange clears timer, happy path historyId advance, messagesAdded batch-fetch path, skip when phase != live, 404 fallback logs + resets state)
    - src/routes/api/gmail/history/+server.ts — GET proxy: enforces locals.accountEmail, requires startHistoryId, forwards Gmail 404 verbatim
  modified:
    - src/lib/sync/state-machine.ts — transitionToLive() and bootSyncStateMachine live-branch call scheduleNextPoll(); stopSyncStateMachine() calls stopIncrementalPoll()
    - src/lib/components/SyncChip.svelte — isHistoryFallback derived (phase=fetching_recent && most-recent error kind=history_fallback) drives the "↻ history expired · re-syncing last 30 days" text + amber accent
    - src/lib/components/SyncChip.test.ts — added 7th test asserting the history-expired chip text path
    - src/mocks/handlers.ts — history.list handler extended with the `fixture_added` branch (synthetic messagesAdded entry) alongside the existing `expired_id` → 404 branch
    - src/mocks/browser.ts — added in-app /api/gmail/history handler (404 for expired_id, empty delta otherwise) so the E2E flow does not fall through to the real proxy
    - src/routes/(app)/universe/+page.svelte — in the e2e=1 branch, expose window.__emailNodeDb + __emailNodeRunIncrementalPoll for E2E seeding + poll-triggering
    - e2e/sync.spec.ts — added "chip — shows history expired state when fallback triggers" test (6 tests total)

key-decisions:
  - 'Fire-and-forget bootSyncStateMachine in the fallback path. Awaiting would let the recent-window re-sync complete inline (MSW returns empty messages, so transition_to_live runs in microseconds) and the chip would never get a chance to surface the "history expired" state to the user.'
  - 'Detect history-fallback in the chip via the most-recent error log entry rather than a new transient field on syncState. Avoids a Dexie schema bump mid-Phase-2 — the v2 schema bump belongs to Phase 3 with embeddings + clusters + companyNodes.'
  - 'Gmail historyTypes request param uses Gmail-documented singular enum values (messageAdded, labelAdded, labelRemoved). The googleapis SDK types accept arbitrary string[] for the param so the singular forms compile cleanly. Response shape uses plural keys (messagesAdded, labelsAdded, labelsRemoved) — this matches the SDK Schema$History type AND what applyHistoryDeltas consumes.'
  - 'Add an in-app /api/gmail/history handler to src/mocks/browser.ts. The original browser worker only intercepted /api/sync/start, /api/gmail/messages, /api/gmail/batch-get and the underlying Gmail surfaces. The history poll would hit the real SvelteKit proxy and 500 ("no_token_record") during E2E. The fix mirrors the Gmail-fixture handler one level higher in the proxy chain.'
  - 'Dynamic import("./state-machine") inside the fallback path breaks the circular module dep at load time. The actual function call happens far after both modules finish loading, so the dynamic resolution is essentially zero-cost compared to a top-level static import that would create an undefined-export cycle.'
  - 'window.__emailNodeDb + __emailNodeRunIncrementalPoll exposure is gated on the same e2e=1 query param the MSW worker uses. Production builds never expose these — they live in the same onMount conditional that bootstraps MSW.'

patterns-established:
  - 'Visibility-aware timer loop: setTimeout body wrapped in inFlight guard + try/finally so the next reschedule runs even on poll error. The visibilitychange handler is the same scheduleNextPoll function — flipping focus cancels the existing timer and reschedules with the new cadence in one idempotent call.'
  - 'Fire-and-forget recovery branches when the UI signal depends on intermediate state. The chip needs to see phase=fetching_recent for at least one render before the inline re-sync transitions back to live.'
  - 'Chip state derivation from cross-table reactive sources (phase + errors[0].kind). Patterns over schema flags — every new chip-recovery state in later phases can layer on the same pattern by adding a new ErrorRow kind without touching syncState.'
  - 'MSW handlers must mirror BOTH the Gmail surface AND the in-app proxy. Anywhere the state machine fetches a proxy route, the browser worker needs its own handler; otherwise the proxy falls through to the real SvelteKit route which fails without real auth.'
  - 'Singular-noun request enum / plural-noun response shape for Gmail history types. Documented in apply-history.ts and the /api/gmail/history proxy comment block so future readers see why the two sides differ.'

requirements-completed: [SYNC-02, SYNC-07]

# Metrics
duration: 90min
completed: 2026-05-24
---

# Phase 02 Plan 04: Incremental History Polling Summary

**Visibility-aware poll loop against `users.history.list` (5 min visible / 30 min hidden), atomic Dexie label-delta application via applyHistoryDeltas, batch-fetch for `messagesAdded` refs, and a SYNC-07 historyId-404 fallback that logs the event, resets to `fetching_recent` with a fresh baseline historyId, and lets the SyncChip surface "↻ history expired · re-syncing last 30 days" while the recent-window re-sync completes in the background.**

## Performance

- **Duration:** ~90 min (3 tasks; ~24 min compressed coding, ~66 min Playwright server-spin / suite runs)
- **Started:** 2026-05-24T16:18:03Z
- **Completed:** 2026-05-24T17:48:25Z
- **Tasks:** 3
- **Files created:** 5
- **Files modified:** 7
- **Tests added:** 9 (7 apply-history + 7 incremental-poll + 1 SyncChip + 1 Playwright = 16 new test cases; Vitest total now 74; Playwright total now 6)

## Accomplishments

- **SYNC-02 (5 min visible / 30 min hidden poll cadence):** `scheduleNextPoll()` reads `document.visibilityState` on every call. The same function is the `visibilitychange` listener — flipping focus cancels the in-flight timer and reschedules with the new cadence in one call. Polls never overlap because the next timer is only set in the post-poll `finally` block. Verified by 3 vitest cases using `vi.useFakeTimers()` + `vi.getTimerCount()` + a `clearTimeout` spy.
- **SYNC-07 (historyId-404 fallback to recent-window re-sync):** when `/api/gmail/history` returns 404, `handleHistoryFallback` logs `kind: 'history_fallback'`, resets `db.syncState` to `phase: 'fetching_recent'` with a freshly-fetched baseline historyId, and **fire-and-forgets** `bootSyncStateMachine` to drive the re-sync. The fire-and-forget is the only correct shape: awaiting would let the inline re-sync complete in microseconds (MSW returns empty messages → `transitionToLive` immediately) and the chip would never get to surface the fallback state to a real user. Verified by the SYNC-07 vitest case AND the Playwright `chip — shows "history expired" state when fallback triggers` test.
- **applyHistoryDeltas (label-delta transform):** translates a Gmail `history.list` response into atomic Dexie writes inside `db.transaction('rw', db.messages, ...)`. Coalesces add/remove label pairs within a response so the final write is idempotent. Re-derives `isRead` (from `!labelIds.includes('UNREAD')`) and `isStarred` (from `labelIds.includes('STARRED')`) per-row. Label changes targeting unknown threads are silent no-ops — no partial-row insertion. `messagesDeleted` entries are intentionally ignored (Phase 5 scope). 7 contract tests passing.
- **`/api/gmail/history` proxy:** mirrors the auth pattern from `/api/sync/start` and `/api/gmail/messages` — enforces `locals.accountEmail`, requires `startHistoryId`, redirects `InvalidGrantError` to `/reconnect`, and forwards Gmail's 404 verbatim via `error(404, 'history_expired')` so the browser-side state machine sees a real 404 (not 500).
- **SyncChip history-expired surface:** `isHistoryFallback = phase === 'fetching_recent' && errors[0]?.kind === 'history_fallback'` drives both the amber accent and the "↻ history expired · re-syncing last 30 days" text. No new field on `syncState`; the existing live queries on `phase` and `errors` are reused. Closes D-04 from 02-CONTEXT.md.
- **State-machine integration:** `transitionToLive()` and the live-branch of `bootSyncStateMachine()` now call `scheduleNextPoll()`. `stopSyncStateMachine()` calls `stopIncrementalPoll()` so unmount tears down both the visibility handler and the pending timer.
- **Phase 2 acceptance suite is green end-to-end:** `npm test` 13/13 files / 74/74 tests, `npm run check` clean, `npm run lint` clean, `npm run build` succeeds, `npx playwright test` 6/6 passing.

## Task Commits

Atomic per-task (TDD: test → feat sequence):

1. **Task 1 RED:** `7eff5d5` test(02-04): add failing tests for applyHistoryDeltas
2. **Task 1 GREEN:** `53f9484` feat(02-04): implement applyHistoryDeltas pure helper
3. **Task 2:** `30d4272` feat(02-04): add /api/gmail/history proxy and MSW fixture_added branch
4. **Task 3 RED:** `b11179a` test(02-04): add failing tests for incremental-poll and chip history-expired
5. **Task 3 GREEN:** `6f92ea9` feat(02-04): wire incremental polling and history-fallback chip state

(Plan-end metadata commit follows this SUMMARY.)

## Decisions Made

| Decision | Rationale |
| --- | --- |
| Fire-and-forget `bootSyncStateMachine` in the fallback path | Awaiting it lets the inline recent-window re-sync run in microseconds, transitioning phase back to `live` before the chip's reactive subscription gets a chance to render the `fetching_recent` + `history_fallback` combination. The fire-and-forget keeps the chip visually accurate for the duration of the fallback. |
| Detect history-fallback in the chip via `errors[0]?.kind` rather than a new `syncState` field | Avoids a Dexie schema bump mid-Phase-2 (v2 is reserved for Phase 3 with embeddings + clusters + companyNodes). The pattern generalizes: every future chip-recovery state can layer on by adding a new `ErrorRow` kind, no schema change. |
| Gmail historyTypes request uses singular enum (`messageAdded`, `labelAdded`, `labelRemoved`); response keys use plural (`messagesAdded`, `labelsAdded`, `labelsRemoved`) | This is what Gmail's API + the `googleapis` SDK schema documents. The plural is what `applyHistoryDeltas` consumes (matches `Schema$History` from the SDK). Documented in the proxy comment so future readers see why. |
| Add an in-app `/api/gmail/history` handler to `src/mocks/browser.ts` | The browser worker previously only intercepted the three Phase-2 proxy routes from 02-03 (`/api/sync/start`, `/api/gmail/messages`, `/api/gmail/batch-get`). The new poll route would fall through to the real SvelteKit proxy in E2E and 500 on `no_token_record`. Mirroring the Gmail-fixture branch logic one level higher in the proxy chain is the minimum surgical fix. |
| Dynamic `import('./state-machine')` inside `handleHistoryFallback` | `state-machine.ts` statically imports `scheduleNextPoll` from `incremental-poll.ts`; `incremental-poll.ts` needs `bootSyncStateMachine` for the fallback path. A top-level static import here creates a circular dep that resolves to `undefined` at module-load time. Dynamic resolution runs after both modules finish loading. |
| Expose `window.__emailNodeDb` + `__emailNodeRunIncrementalPoll` in the `e2e=1` branch | Required to seed Dexie with the expired-historyId fixture and trigger a deterministic poll from the Playwright test. Gated on the same query param that bootstraps MSW so production builds are unaffected. |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fallback recovery completes inline, denying the chip its "history expired" render window**

- **Found during:** Task 3 first Playwright E2E run (`chip — shows "history expired" state when fallback triggers` test).
- **Issue:** The plan's `handleHistoryFallback` awaited `bootSyncStateMachine` after writing `phase: 'fetching_recent'`. In the E2E environment (and any real env where the recent-window sync is fast — empty inbox, idle history.list, etc.), the inline re-sync completes in microseconds and transitions back to `phase: 'live'` before Svelte's liveQuery flushes the intermediate state to the chip's render. The Playwright assertion observed `✓ up to date · just now 1` instead of `history expired`.
- **Fix:** Switched to `void bootSyncStateMachine().catch(err => console.error(...))` — fire-and-forget. The recent-window re-sync still runs (`bulkPut` upserts are idempotent), but the chip's liveQuery now sees `fetching_recent` for at least one render cycle, satisfying both the unit test (which already had a 50ms sleep slack) AND the new Playwright assertion (which polls for 5 s).
- **Files modified:** `src/lib/sync/incremental-poll.ts`.
- **Verification:** All 7 incremental-poll vitest cases green; Playwright `chip — shows "history expired"` test green (6/6 total).
- **Committed in:** `6f92ea9` (Task 3 GREEN).

**2. [Rule 3 - Blocking] E2E browser worker missing in-app `/api/gmail/history` handler — falls through to the real SvelteKit proxy and 500s on `no_token_record`**

- **Found during:** Task 3 first Playwright E2E run — WebServer log showed `[500] GET /api/gmail/history` and `Error: no_token_record`.
- **Issue:** `src/mocks/browser.ts` (created in 02-03) intercepted `/api/sync/start`, `/api/gmail/messages`, `/api/gmail/batch-get`, and the underlying `gmail.googleapis.com` surfaces. The new poll route was not in the inAppHandlers list, so the browser fetch fell through to the real SvelteKit route. The real route called `gmailClientFor(accountEmail)` which threw `no_token_record` for the E2E test account.
- **Fix:** Added an in-app `*/api/gmail/history` handler to `src/mocks/browser.ts` that mirrors the Gmail-fixture handler one level higher in the proxy chain — `expired_id` returns 404, default returns an empty `history: []` delta.
- **Files modified:** `src/mocks/browser.ts`.
- **Verification:** Playwright `chip — shows "history expired"` test green; WebServer log no longer shows 500s.
- **Committed in:** `6f92ea9` (Task 3 GREEN).

**3. [Rule 3 - Blocking] Unused `eslint-disable-next-line no-console` directive flagged by lint**

- **Found during:** Task 3 first `npm run lint` run.
- **Issue:** I added an `// eslint-disable-next-line no-console` above the `console.error` inside `runIncrementalPoll`'s `setTimeout` catch block, assuming the project's eslint config bans `no-console`. The flat config does NOT ban it (or `console.error` is exempted), so the disable directive was reported as unused.
- **Fix:** Removed the directive. `console.error` is fine on its own.
- **Files modified:** `src/lib/sync/incremental-poll.ts`.
- **Verification:** `npm run lint` exits 0 / 0 errors / 0 warnings.
- **Committed in:** `6f92ea9` (Task 3 GREEN).

---

**Total deviations:** 3 auto-fixed (1× Rule 1 bug, 2× Rule 3 blocking). No scope creep — every plan requirement remains in scope and all acceptance criteria pass.

## Issues Encountered

### `[INEFFECTIVE_DYNAMIC_IMPORT]` build warning

The Vite build prints `src/lib/sync/state-machine.ts is dynamically imported by src/lib/sync/incremental-poll.ts but also statically imported by src/routes/(app)/universe/+page.svelte, dynamic import will not move module into another chunk.` This is informational only — the dynamic import's purpose is to break the *circular module-load* dependency at runtime, not to move the module into its own chunk. The warning could be silenced by also dynamically importing from the universe page, but that costs first-paint latency for zero benefit. Documented here as a known build-time noise item, not a deviation.

### Playwright run time

The full 6-test E2E suite took ~44 minutes on this machine on the second run (Windows preview server warmup + plugin times documented at the head of the build log). Subsequent runs reuse the preview server and complete in single-digit minutes. Not a deviation; not a code change.

## User Setup Required

None — no new external service configuration. The new MSW handlers run in-process; the existing `e2e_account` cookie + `PLAYWRIGHT=1` bypass from 02-03 covers the new test too.

## Open Questions Surfaced for Phase 3

- **`messagesDeleted` handling in Phase 5:** intentionally ignored here. Phase 5 (triage delete) is the right owner. The TODO is documented in `applyHistoryDeltas`'s comment block and the SUMMARY's `requirements-completed` list.
- **History pagination:** `applyHistoryDeltas` returns `finalHistoryId` from `resp.historyId` and the proxy passes through `nextPageToken`, but the current poll loop does not iterate pagination. At Phase 2 scale (≤5 min between polls, single user) one history page is plenty. If Phase 6 backfill ever resumes after a multi-week offline gap, the poll should loop on `nextPageToken` until exhausted — straightforward extension when needed.
- **Backfill cadence under SYNC-02:** when Phase 6 lands the `fetching_history` phase for old-mail backfill, decide whether the 5-min/30-min cadence applies to that phase too or whether backfill runs as an unthrottled drain. Plan it in Phase 6's planning round.

## Phase 2 Closeout

**Phase 2 is now complete.** Acceptance signal:

- `npm test` — 13 files / 74 tests passing.
- `npm run check` — 0 errors / 0 warnings.
- `npm run lint` — clean.
- `npm run build` — succeeds (one informational `INEFFECTIVE_DYNAMIC_IMPORT` noted above).
- `npx playwright test` — 6/6 passing.
- All Phase 2 requirements complete: SYNC-01 ✓, SYNC-02 ✓, SYNC-03 ✓, SYNC-04 ✓, SYNC-05 ✓, SYNC-06 ✓, SYNC-07 ✓, READ-01 ✓, READ-02 ✓, META-04 ✓.

**Ready for Phase 3 (Brains):**

- Dexie schema is at v1 throughout Phase 2. Phase 3 owns the v2 bump (adding `embeddings`, `clusters`, `companyNodes`). The version-block-per-bump migration pattern from 02-01-SUMMARY is the contract.
- The chip's `isHistoryFallback` derivation is a template for Phase 3's AI-budget-exhausted state, Phase 4's logo-fetch-failed state, etc. Future chip-recovery states layer on by adding `ErrorRow.kind` values without touching `syncState`.
- The `/api/gmail/history` proxy follows the same auth + InvalidGrantError pattern as the other three proxies — Phase 3's Voyage embed proxy + Phase 3's Claude messages proxy can copy this shape directly.
- The fire-and-forget recovery pattern is a real one Phase 3+ will reach for: any time UI surfaces intermediate state, awaiting the full recovery defeats the visibility.

---

_Phase: 02-persistence-sync_
_Plan: 02-04_
_Completed: 2026-05-24_

## Self-Check: PASSED

- All 12 listed key-files present on disk.
- All 5 task commits found in `git log --all`: `7eff5d5`, `53f9484`, `30d4272`, `b11179a`, `6f92ea9`.
- `npm test`: 13 files / 74 tests passing.
- `npm run check`: 0 errors / 0 warnings.
- `npm run lint`: clean (no formatter/linter errors).
- `npm run build`: succeeds (1 informational `INEFFECTIVE_DYNAMIC_IMPORT` documented under "Issues Encountered").
- `npx playwright test`: 6/6 passing.
