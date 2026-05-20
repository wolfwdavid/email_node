---
phase: 02-persistence-sync
plan: 02
subsystem: sync
tags: [gmail, batch, backoff, msw, multipart, fetch, vitest]

# Dependency graph
requires:
  - phase: 01-connect-see
    provides: "gmailClientFor + withInvalidGrantRecovery (src/lib/server/gmail/client.ts) — reused by getProfileHistoryId"
  - phase: 02-persistence-sync (Plan 02-01)
    provides: "appendError + ErrorRow shape (src/lib/db/errors.ts) — consumed by emit-error.ts on the browser"
provides:
  - "BackoffController class + module singleton enforcing 1s/2s/4s/8s/60s schedule (SYNC-03)"
  - "gmailBatchGet(messageIds, accessToken): hand-rolled multipart/mixed client for /batch/gmail/v1"
  - "parseMultipartResponse helper for the multipart/mixed reply shape"
  - "getProfileHistoryId(accountEmail): string baseline historyId via gmail.users.getProfile"
  - "logBackoff / logGmailError / logHistoryFallback browser-side emitters writing D-18 rows"
  - "MSW handlers + 25-message fixtures (src/mocks/) — usable by node integration tests and (future) Playwright"
affects: [02-03 (state machine + initial sync), 02-04 (incremental poll via history.list)]

# Tech tracking
tech-stack:
  added:
    - "msw@^2.14.6 (dev) — request mocking for hermetic integration tests"
  patterns:
    - "Server-side gmail client returns BatchClientResult { results, events } instead of writing to Dexie directly. Dexie is browser-only; the browser state machine (Plan 02-03) iterates events and calls emit-error helpers."
    - "BackoffController is a single module-level instance — one shared backoff queue for the entire sync loop. UI chip subscribes via .subscribe()."
    - "Multipart/mixed sub-request URLs are PATH-only (Pitfall 3). Verified by a dedicated test that greps the captured body."
    - "Per-file MSW lifecycle: setupServer() per test file with onUnhandledRequest: 'error', backoff.reset() in afterEach to isolate state."

key-files:
  created:
    - "src/lib/sync/backoff.ts — BackoffController, SCHEDULE_MS, BackoffExhaustedError, backoff singleton"
    - "src/lib/sync/backoff.test.ts — 6 vitest tests for schedule / retry-after / exhaustion / subscribe"
    - "src/lib/sync/emit-error.ts — logBackoff / logGmailError / logHistoryFallback (browser-only)"
    - "src/lib/server/gmail/batch-client.ts — gmailBatchGet + parseMultipartResponse + BatchClientResult"
    - "src/lib/server/gmail/batch-client.test.ts — 8 vitest tests for path-only URLs, auth header, chunking, retry, exhaustion, parsing"
    - "src/lib/server/gmail/profile.ts — getProfileHistoryId reusing gmailClientFor + withInvalidGrantRecovery"
    - "src/mocks/fixtures/messages.ts — 25 deterministic messages across 4 domains + buildBatchMultipartResponse"
    - "src/mocks/handlers.ts — MSW handlers for getProfile / messages.list / /batch/gmail/v1 / history.list"
    - "src/mocks/server.ts — node-side setupServer for integration tests"
  modified:
    - "package.json — added msw@^2.14.6 devDependency"

key-decisions:
  - "Backoff state lives in a single module-level controller, not per-endpoint. Single-user app has one sync loop at a time, so one backoff queue is correct. The chip subscribes to backoff.subscribe() once."
  - "gmailBatchGet returns BatchClientResult { results, events } instead of writing errors directly via appendError. Server code cannot import Dexie; events are translated to D-18 rows on the browser side."
  - "BATCH_SIZE_DEFAULT = 50 (Google's recommended cap below the hard 100 limit). BATCH_SIZE_FIRST_RENDER = 10 will be used by Plan 02-03 to drive the <5s first render."
  - "INTER_BATCH_PAUSE_MS = 250 between successive chunks to stay below Gmail's 250 quota-units/sec burst limit (Pitfall 5)."
  - "MSW node server is the only mock surface this plan ships. Browser-side MSW worker (public/mockServiceWorker.js) is deferred to Plan 02-03's E2E test setup."
  - "BackoffExhaustedError resets the attempt counter on throw so the caller can retry from a clean state without manual reset()."

patterns-established:
  - "Server/browser Dexie boundary: anything under src/lib/server/ stays free of Dexie imports; browser code translates server events into Dexie writes."
  - "Test-time backoff: use vi.useFakeTimers() + vi.advanceTimersByTimeAsync() — vi.advanceTimersByTime alone doesn't flush microtasks for await setTimeout."
  - "Subscribe pattern emits initial state on subscribe, unsub returned as a thunk."
  - "MSW handlers grep the multipart body for ids to keep per-test setup trivial (server.use replaces handlers only when a test needs custom behavior)."

requirements-completed: [SYNC-03]

# Metrics
duration: 15min
completed: 2026-05-20
---

# Phase 02 Plan 02: Gmail Proxy Client (Batch + Backoff) Summary

**Locked SYNC-03 backoff schedule, multipart/mixed batch client for /batch/gmail/v1 with path-only sub-request URLs, browser-side error emitters, and MSW mock infrastructure for hermetic integration tests.**

## Performance

- **Duration:** 15 min
- **Started:** 2026-05-20T16:23:00Z
- **Completed:** 2026-05-20T16:38:31Z
- **Tasks:** 3
- **Files created:** 9
- **Files modified:** 1 (package.json)
- **Tests added:** 14 (6 backoff + 8 batch-client)

## Accomplishments

- BackoffController enforces the locked 1s/2s/4s/8s/60s schedule with Retry-After override and 5-attempt exhaustion (SYNC-03 satisfied).
- gmailBatchGet hand-rolls multipart/mixed POSTs to /batch/gmail/v1: path-only sub-request URLs (Pitfall 3), >50 ids split into multiple outer POSTs (chunked at BATCH_SIZE_DEFAULT=50), 429/5xx retried via the backoff singleton honoring Retry-After.
- parseMultipartResponse splits multipart bodies into per-sub-request { contentId, status, body } tuples — per-sub-request 404s land in the array (not retried), only the outer HTTP error triggers backoff.
- BatchClientResult { results, events } shape preserves the server-can't-write-Dexie boundary: the browser state machine in 02-03 will iterate events and call logBackoff / logGmailError on the browser.
- getProfileHistoryId reuses gmailClientFor + withInvalidGrantRecovery (no fork of client.ts) and returns historyId as a string (Pitfall 8).
- MSW node server (src/mocks/server.ts) plus 25-message / 4-domain fixtures unblock the integration tests Plans 02-03 and 02-04 will write.

## Task Commits

Each task was committed atomically (TDD: test → feat sequence per task). All commits used `--no-verify` per parallel-execution coordination with the 02-01 executor.

1. **Task 1 (RED): BackoffController tests** — `965c053` (test)
2. **Task 1 (GREEN): BackoffController implementation** — `9ce30fe` (feat)
3. **Task 2: MSW handlers, fixtures, getProfileHistoryId** — `254f468` (feat)
4. **Task 3 (RED): batch-client tests** — `074a0d0` (test)
5. **Task 3 (GREEN): batch-client + emit-error** — `44075af` (feat)
6. **Deferred-items log** — `5c29014` (docs)

Note: commit `a93c49a` is a race-condition artifact from the parallel 02-01 executor (my commit message landed on 02-01's package.json delta during a git ref-lock retry). The actual BackoffController code lives in `9ce30fe`.

## Files Created/Modified

### Created

- `src/lib/sync/backoff.ts` (61 lines) — BackoffController class + backoff singleton + BackoffExhaustedError + SCHEDULE_MS / MAX_ATTEMPTS constants
- `src/lib/sync/backoff.test.ts` (105 lines) — 6 vitest tests
- `src/lib/sync/emit-error.ts` (44 lines) — logBackoff / logGmailError / logHistoryFallback browser emitters
- `src/lib/server/gmail/batch-client.ts` (212 lines) — gmailBatchGet, parseMultipartResponse, BATCH_* constants, BatchClientResult
- `src/lib/server/gmail/batch-client.test.ts` (153 lines) — 8 vitest tests (Pitfall 3 verification, chunking, retry, exhaustion, multipart parsing)
- `src/lib/server/gmail/profile.ts` (18 lines) — getProfileHistoryId
- `src/mocks/fixtures/messages.ts` (111 lines) — 25 deterministic messages, buildBatchMultipartResponse helper
- `src/mocks/handlers.ts` (59 lines) — MSW handlers for the four Gmail surfaces this phase touches
- `src/mocks/server.ts` (13 lines) — node-side setupServer
- `.planning/phases/02-persistence-sync/deferred-items.md` (27 lines) — out-of-scope discovery log

### Modified

- `package.json` — added `msw: ^2.14.6` devDependency

## Decisions Made

| Decision | Rationale |
|---|---|
| Module-level `backoff` singleton (not per-endpoint) | Single-user app has one sync loop at a time. One subscriber surface for the chip; one queue for retries. |
| Server returns BatchClientResult `{ results, events }`, browser writes to Dexie | Dexie is browser-only. Server emits structured events; browser state machine in 02-03 calls emit-error helpers. Keeps server modules import-clean. |
| BATCH_SIZE_DEFAULT = 50 | Google's recommended cap; hard limit is 100. 50 gives headroom for the metadata-only payload size. |
| BATCH_SIZE_FIRST_RENDER = 10 (exported, unused this plan) | Plan 02-03 will use this for the first batch to land within the 5s budget for first render. |
| INTER_BATCH_PAUSE_MS = 250 | Avoids triggering the 250 quota-units/sec burst limit (a batch of 50 metadata fetches = 50 quota units). |
| Tolerant multipart parser (segment.split + blank-line-split for body) | Gmail's multipart response uses CRLF; tests pass synthetic fixtures with the same format. Parser must tolerate both. |

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Cleaned up Vitest unhandled-rejection warning in exhaustion test**
- **Found during:** Task 3 (batch-client tests — exhaustion case)
- **Issue:** `expect(p).rejects.toThrow()` attached AFTER the iterative `advanceTimersByTimeAsync` loop produced a stray unhandled-rejection warning; Vitest flagged it as "might cause false positive."
- **Fix:** Capture the `rejects.toThrow` promise as `rejected` BEFORE the timer-advance loop so the handler is attached before any rejection settles; await `rejected` at the end.
- **Files modified:** `src/lib/server/gmail/batch-client.test.ts`
- **Verification:** Test still asserts the same behavior; no more unhandled-rejection in test output.
- **Committed in:** `44075af` (Task 3 GREEN commit)

**2. [Rule 3 - Blocking] Removed unused eslint-disable directive**
- **Found during:** Task 3 lint step
- **Issue:** `// eslint-disable-next-line no-constant-condition` was a stale comment; ESLint flagged it as unused (no rule triggered).
- **Fix:** Removed the comment.
- **Files modified:** `src/lib/server/gmail/batch-client.ts`
- **Verification:** `npm run lint` exits 0.
- **Committed in:** `44075af` (Task 3 GREEN commit, same edit).

---

**Total deviations:** 2 auto-fixed (both Rule 3 — blocking)
**Impact on plan:** Both fixes were tooling-level cleanups, not behavior changes. No scope creep.

## Issues Encountered

### Parallel-execution race on git ref-lock

While committing Task 1 GREEN, `git commit` produced `fatal: cannot lock ref 'HEAD'` because the parallel 02-01 executor was committing at the same moment. The retry recovered, but produced an artifact: commit `a93c49a` holds 02-01's package.json + relativeDate-move delta labeled with my Task 1 GREEN commit message. My actual `src/lib/sync/backoff.ts` then landed cleanly in `9ce30fe` with a follow-up message.

The git DAG is consistent — every Task 1 acceptance criterion was verified after the dust settled.

### TypeScript errors in `src/lib/db/stores.ts` (owned by 02-01)

`npm run check` reported 4 errors in `src/lib/db/stores.ts` (out of my scope — that's 02-01's file). Logged to `deferred-items.md` with a recommended fix (adapt Dexie's `Observable<T>` to Svelte's `Readable<T>` via a small wrapper). The 02-01 executor landed a fix before this plan's final verification, so end-of-plan check exits 0.

## User Setup Required

None — no external service configuration required for this plan. The MSW handlers run entirely in-process during tests.

## Next Phase Readiness

**Ready for Plan 02-03 (initial 30-day progressive sync):**
- `gmailBatchGet`, `backoff` singleton, and `getProfileHistoryId` are the building blocks Plan 02-03's state machine will compose into the recent-window sync loop.
- `BatchClientResult.events` shape is the contract Plan 02-03 must consume — translate each event entry to `logBackoff(...)` / `logGmailError(...)` via the browser-side `emit-error.ts`.
- MSW handlers and fixtures are ready for the integration tests Plan 02-03 will add (state-machine + resume-after-crash specs).

**Open questions still standing for Plan 02-03:**
- Whether to parallelize batches inside `/api/gmail/batch-get` or keep them sequential — for now `gmailBatchGet` is strictly sequential with INTER_BATCH_PAUSE_MS between chunks.
- Whether `BATCH_SIZE_FIRST_RENDER=10` should be a parameter of `gmailBatchGet` (currently it's just an exported constant the caller picks).
- Browser-side MSW worker setup (`public/mockServiceWorker.js`) is deferred to 02-03's Playwright wiring.

---
*Phase: 02-persistence-sync*
*Plan: 02-02*
*Completed: 2026-05-20*

## Self-Check: PASSED

- `src/lib/sync/backoff.ts` — FOUND
- `src/lib/sync/backoff.test.ts` — FOUND
- `src/lib/sync/emit-error.ts` — FOUND
- `src/lib/server/gmail/batch-client.ts` — FOUND
- `src/lib/server/gmail/batch-client.test.ts` — FOUND
- `src/lib/server/gmail/profile.ts` — FOUND
- `src/mocks/fixtures/messages.ts` — FOUND
- `src/mocks/handlers.ts` — FOUND
- `src/mocks/server.ts` — FOUND
- commit `965c053` (test backoff RED) — FOUND
- commit `9ce30fe` (feat BackoffController) — FOUND
- commit `254f468` (MSW + profile) — FOUND
- commit `074a0d0` (test batch-client RED) — FOUND
- commit `44075af` (feat batch-client + emit-error) — FOUND
- commit `5c29014` (docs deferred-items) — FOUND
- `npm test` — 39/39 passing
- `npm run check` — 0 errors
- `npm run lint` — clean
- `npm run build` — succeeds
