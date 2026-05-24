---
phase: 02-persistence-sync
verified: 2026-05-24T13:58:00Z
status: passed
score: 10/10 must-haves verified
human_verification:
  - test: "Live OAuth flow — first render within 5 seconds against a real Gmail account"
    expected: "First sender row visible within 5 seconds of signing in with a real Google account and completing consent"
    why_human: "Requires a real Gmail account and live network; MSW-mocked E2E covers the code path, but live latency (API round-trips, IndexedDB writes on cold start) cannot be asserted without real credentials and a populated inbox."
  - test: "Incremental poll cadence — focused vs backgrounded"
    expected: "Chip flips to '✓ up to date · just now' within 5 minutes of staying focused; poll pauses for 30 minutes when tab is backgrounded"
    why_human: "Requires real time passage (5 min / 30 min timers). Vitest unit tests verify the schedule constants and clearTimeout/schedule logic; live validation requires a connected session."
  - test: "historyId-404 fallback against real Gmail"
    expected: "After forcing historyId expiry (manual DevTools write), next poll triggers '↻ history expired · re-syncing last 30 days' chip text, then recovers to live"
    why_human: "Requires a real Gmail account with a real historyId that can be manually expired. The unit test covers the code path with MSW; real Gmail timing may differ."
---

# Phase 2: Persistence & Sync Verification Report

**Phase Goal:** Build the data flywheel — IndexedDB cache with Dexie, progressive 30-day sync with honest progress UI, incremental polling, exponential backoff, and resume-after-crash. By end of phase, closing the tab mid-sync and reopening resumes from the last checkpoint.

**Verified:** 2026-05-24T13:58:00Z
**Status:** PASSED
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|---------|
| 1 | Initial sync renders first sender row within 5s (SYNC-01) | VERIFIED | Playwright E2E `first render within 5s` passes in 2.5s total; `BATCH_SIZE_FIRST_RENDER=10` honored in state machine at line 126 of `state-machine.ts`; `bootSyncStateMachine` called in `+page.svelte` onMount |
| 2 | Closing tab mid-sync and reopening resumes from last checkpoint without re-fetching synced data (SYNC-06) | VERIFIED | `db.transaction('rw', db.messages, db.syncState, ...)` wraps both `bulkPut(rows)` and `syncState.put(checkpoint)` atomically in `state-machine.ts:166`; `recentPageToken` read on resume at line 89; state-machine test with `txSpy` verifies atomic write coverage |
| 3 | Incremental poll fires every 5 min focused / 30 min backgrounded; cadence flips on visibilitychange (SYNC-02) | VERIFIED | `POLL_INTERVAL_FOCUSED_MS = 5 * 60_000` and `POLL_INTERVAL_HIDDEN_MS = 30 * 60_000` at `incremental-poll.ts:29-30`; `visibilitychange` handler added at line 66 and removed at line 77; `scheduleNextPoll` is itself the handler so flip is immediate |
| 4 | Gmail 429 → exponential backoff 1s/2s/4s/8s/60s + Retry-After honored (SYNC-03) | VERIFIED | `SCHEDULE_MS = [1000, 2000, 4000, 8000, 60_000]` in `backoff.ts:7`; `Retry-After` header parsed in `batch-client.ts:115-116`; `backoff.wait(retryAfterMs)` called in retry loop; 6 vitest tests for schedule + override pass |
| 5 | Dexie schema persists messages, syncState, errors; schema v1 migration-safe (SYNC-04) | VERIFIED | `EmailNodeDB` version 1 with compound index `[senderDomain+internalDate]`; `bulkPut` idempotence verified by 5 tests in `messages.test.ts`; `db` singleton exported |
| 6 | Every sync stage has explicit UI; no silent spinners (SYNC-05) | VERIFIED | `SyncChip` shows `syncing recent · N / M` (fetching_recent), `✓ up to date · Nm ago` (live), `⚠ rate limited · retrying in Ns` (backoff), `↻ history expired · re-syncing last 30 days` (fallback); 6 SyncChip component tests cover each state |
| 7 | historyId-404 fallback resets to recent-window re-sync (SYNC-07) | VERIFIED | `handleHistoryFallback` in `incremental-poll.ts:156-199` logs `history_fallback`, resets `phase: 'fetching_recent'`, fetches fresh `historyId`, fire-and-forgets `bootSyncStateMachine`; SYNC-07 vitest test + Playwright `chip — shows "history expired"` test both pass |
| 8 | Drawer overlay opens on sender row click; 400-480px wide; Escape/backdrop/× close (READ-01) | VERIFIED | `ThreadDrawer.svelte` renders `<aside data-testid="drawer">` at `width: 440px`; backdrop `onclick={onClose}` at line 28; `keydown Escape → onClose` at line 19; `×` close button at line 46; Playwright tests for Escape and backdrop pass |
| 9 | Drawer lists domain threads from Dexie via `domainThreads(domain)` (READ-02) | VERIFIED | `ThreadDrawer.svelte` imports and calls `domainThreads(domain)` from `$lib/db/stores`; `domainThreads` uses compound-index range query `[senderDomain+internalDate]`; drawer E2E test asserts `[data-testid="drawer-row"]` is visible |
| 10 | Chip click → ErrorFlyout with Copy-as-JSON; uncapped error count badge (META-04) | VERIFIED | `ErrorFlyout.svelte` has `data-testid="error-flyout"` and `data-testid="copy-json-btn"` with `copyAsJson()` writing full errors table; `SyncChip` uses a separate uncapped `db.errors.count()` liveQuery for the badge (WARNING 11 pattern); Playwright test `error flyout — chip click opens flyout with Copy-as-JSON` passes |

**Score:** 10/10 truths verified

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/lib/db/schema.ts` | Dexie v1 schema with EmailNodeDB, db singleton, MessageRow/SyncStateRow/ErrorRow types | VERIFIED | Exists, substantive; exports `class EmailNodeDB extends Dexie`, `export const db`, all 3 interfaces |
| `src/lib/db/errors.ts` | `appendError()` with transactional rolling-100 prune | VERIFIED | Exports `appendError`; uses `db.transaction('rw', db.errors, ...)`; prunes via `orderBy('ts').first()` |
| `src/lib/db/stores.ts` | `senderGroups`, `domainThreads`, `syncStateStore`, `recentErrors` wrappers | VERIFIED | Exports all 4 functions + `SenderGroup` interface; uses `fromStore(asReadable(liveQuery(...)))` with working Subscription adapter |
| `src/lib/utils/relativeDate.ts` | Client-safe relativeDate moved from $lib/server/ | VERIFIED | Exists; `$lib/server/relativeDate.ts` deleted; `universe/+page.server.ts` imports from `$lib/utils/relativeDate` |
| `src/lib/sync/backoff.ts` | BackoffController with 1s/2s/4s/8s/60s schedule | VERIFIED | `SCHEDULE_MS = [1000, 2000, 4000, 8000, 60_000]`; `BackoffExhaustedError`; `backoff` singleton exported |
| `src/lib/sync/emit-error.ts` | `logBackoff`, `logGmailError`, `logHistoryFallback` | VERIFIED | All 3 exported; imports `appendError` from `$lib/db/errors` |
| `src/lib/server/gmail/batch-client.ts` | `gmailBatchGet` with multipart/mixed, ≤50 IDs, Retry-After | VERIFIED | PATH-only sub-request URLs; `BATCH_SIZE_DEFAULT=50`; `Retry-After` header parsed; returns `{ results, events }` |
| `src/lib/server/gmail/profile.ts` | `getProfileHistoryId` returning string | VERIFIED | Imports `gmailClientFor` + `withInvalidGrantRecovery`; returns `String(historyId)` |
| `src/lib/sync/state-machine.ts` | `bootSyncStateMachine()` with no params; atomic checkpoints; BATCH_SIZE_FIRST_RENDER | VERIFIED | No params; `db.transaction('rw', db.messages, db.syncState, ...)` at line 166; `BATCH_SIZE_FIRST_RENDER` used at line 126; `scheduleNextPoll` called from `transitionToLive` |
| `src/lib/sync/parse-message.ts` | Pure `parseGmailMessageToRow` | VERIFIED | Exports `parseGmailMessageToRow`; extracts `senderDomain`, `isRead`, `isStarred`; 8 tests pass |
| `src/routes/api/sync/start/+server.ts` | GET → `{ historyId }` | VERIFIED | Calls `getProfileHistoryId`; 303→/reconnect on `InvalidGrantError` |
| `src/routes/api/gmail/messages/+server.ts` | GET proxy for `users.messages.list` | VERIFIED | Calls `gmail.users.messages.list`; enforces `locals.accountEmail` |
| `src/routes/api/gmail/batch-get/+server.ts` | POST proxy for `gmailBatchGet` | VERIFIED | Calls `gmailBatchGet`; validates `Array.isArray(body.ids)` |
| `src/routes/api/gmail/history/+server.ts` | GET proxy forwarding 404 verbatim | VERIFIED | Calls `gmail.users.history.list`; `error(404, 'history_expired')` on Gmail 404 |
| `src/lib/components/SyncChip.svelte` | D-03 chip states + amber accent + badge | VERIFIED | `data-testid="sync-chip"`; "syncing recent", "✓ up to date", "⚠ rate limited", "↻ history expired" text branches; amber class; uncapped badge |
| `src/lib/components/ErrorFlyout.svelte` | Flyout with Copy-as-JSON + Escape | VERIFIED | `data-testid="error-flyout"`; `data-testid="copy-json-btn"` copies full errors table to clipboard; Escape handler |
| `src/lib/components/SenderList.svelte` | Virtualized `senderGroups` list | VERIFIED | Uses `@humanspeak/svelte-virtual-list`; reads `senderGroups()` |
| `src/lib/components/ThreadDrawer.svelte` | 440px drawer with backdrop/Escape/× | VERIFIED | `data-testid="drawer"`; width 440px; all 3 dismissal paths wired |
| `src/routes/(app)/universe/+page.svelte` | Rewritten page with state machine boot | VERIFIED | Calls `bootSyncStateMachine()` in onMount; hosts `SenderList` + `ThreadDrawer`; `stopSyncStateMachine` on onDestroy |
| `src/routes/(app)/+layout.svelte` | SyncChip in header | VERIFIED | Imports and renders `<SyncChip />` alongside `<HeaderAccount>` |
| `src/lib/sync/incremental-poll.ts` | `scheduleNextPoll`, `runIncrementalPoll`, `stopIncrementalPoll` | VERIFIED | All 3 exported; `POLL_INTERVAL_FOCUSED_MS = 5 * 60_000`; `POLL_INTERVAL_HIDDEN_MS = 30 * 60_000`; `visibilitychange` handler; `logHistoryFallback` on 404; dynamic import breaks circular dep |
| `src/lib/sync/apply-history.ts` | `applyHistoryDeltas` pure helper | VERIFIED | Atomic label updates; `needsBatchFetch` surfaced; `messagesDeleted` ignored; 7 tests pass |
| `e2e/sync.spec.ts` | 6 Playwright tests | VERIFIED | 6/6 pass: first-render, drawer open, Escape close, backdrop close, error flyout, history-expired chip |
| `src/mocks/handlers.ts` | MSW handlers for all 4 Gmail surfaces | VERIFIED | Handlers for `getProfile`, `messages.list`, `/batch/gmail/v1`, `history.list`; `expired_id` → 404 branch |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `state-machine.ts` | `emit-error.ts` | `logBackoff`, `logGmailError` calls after batch event translation | WIRED | Lines 141-148; translates `BatchClientEvent[]` from batch-get response into Dexie error rows |
| `state-machine.ts` | `/api/gmail/batch-get` | `fetch('/api/gmail/batch-get', { method: 'POST', ... })` | WIRED | Line 130; sends `{ ids: batchIds }` body; awaits `{ results, events }` response |
| `state-machine.ts` | `db.messages + db.syncState` | `db.transaction('rw', db.messages, db.syncState, ...)` | WIRED | Line 166; both tables in same atomic transaction per SYNC-06 |
| `universe/+page.svelte` | `state-machine.ts` | `bootSyncStateMachine()` in onMount | WIRED | Line 36 |
| `+layout.svelte` | `SyncChip.svelte` | `import SyncChip` + `<SyncChip />` in header-right | WIRED | Lines 4, 21 |
| `ThreadDrawer.svelte` | `stores.ts` | `domainThreads(domain)` in `$derived` | WIRED | Line 15; feeds thread list via compound-index liveQuery |
| `SenderList.svelte` | `stores.ts` | `senderGroups()` call | WIRED | Imports and calls `senderGroups()` to drive virtualized list |
| `incremental-poll.ts` | `/api/gmail/history` | `fetch('/api/gmail/history?startHistoryId=...')` | WIRED | Lines 91-94 |
| `incremental-poll.ts` | `state-machine.ts` | Dynamic `import('./state-machine')` → `bootSyncStateMachine()` on 404 | WIRED | Lines 195-198; fire-and-forget; dynamic import breaks circular dep |
| `state-machine.ts` | `incremental-poll.ts` | `scheduleNextPoll()` in `transitionToLive()` + live-phase boot | WIRED | Lines 49, 199; `stopIncrementalPoll()` in `stopSyncStateMachine` line 57 |
| `emit-error.ts` | `db/errors.ts` | `import { appendError }` | WIRED | Line 1 |
| `errors.ts` | `db/schema.ts` | `import .*ErrorRow.* from './schema'` | WIRED | Line 1 |
| `stores.ts` | `db/schema.ts` | `import db` singleton + types | WIRED | Line 3 |

---

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|---------|
| SYNC-01 | 02-03 | Progressive initial sync; first thread visible within 5s | SATISFIED | Playwright E2E passes; `BATCH_SIZE_FIRST_RENDER=10`; state machine drives liveQuery → SenderList re-render |
| SYNC-02 | 02-04 | Incremental sync via `users.history.list`; 5min focused / 30min backgrounded | SATISFIED | `incremental-poll.ts` with `POLL_INTERVAL_FOCUSED_MS`/`POLL_INTERVAL_HIDDEN_MS`; visibilitychange handler; 7 tests pass |
| SYNC-03 | 02-02 | 429/5xx backoff 1s/2s/4s/8s/60s + Retry-After; `/batch/gmail/v1` with ≤100 IDs | SATISFIED | `BackoffController` with locked `SCHEDULE_MS`; `gmailBatchGet` with `BATCH_SIZE_DEFAULT=50`; PATH-only sub-requests; 6+8 tests pass |
| SYNC-04 | 02-01 | Metadata persists in IndexedDB via Dexie; never re-fetched if present | SATISFIED | Dexie v1 schema; `bulkPut` idempotent (PK `threadId`); `filterUnknownIds` in state machine skips already-cached IDs |
| SYNC-05 | 02-03 | Explicit UI states; no silent spinners | SATISFIED | SyncChip covers all phases with honest counts, amber accent, countdown; 6 component tests |
| SYNC-06 | 02-03 | Atomic checkpoint per batch; resume on crash | SATISFIED | `db.transaction('rw', db.messages, db.syncState)` wraps both writes; `recentPageToken` + `recentDone` read on resume; txSpy test proves atomicity |
| SYNC-07 | 02-04 | historyId-404 fallback to recent-window re-sync | SATISFIED | `handleHistoryFallback` logs, resets, fire-and-forgets reboot; chip shows "history expired"; Playwright test passes |
| READ-01 | 02-03 | Drawer overlay opens on sender click; shows threads | SATISFIED | `ThreadDrawer` at 440px with backdrop/Escape/×; Playwright drawer tests pass |
| READ-02 | 02-01/03 | Thread-level operations; drawer reads Dexie via `domainThreads` | SATISFIED | `threadId` is Dexie PK; `domainThreads(domain)` uses compound index; drawer backed by liveQuery |
| META-04 | 02-01/03 | Rolling 100-entry error log; exportable as JSON | SATISFIED | `appendError` with transactional rolling-100 prune; `ErrorFlyout` with Copy-as-JSON; uncapped badge count; Playwright flyout test passes |

---

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `src/lib/sync/incremental-poll.ts` | 57 | `console.error('runIncrementalPoll failed', err)` | INFO | Defensive error logging in the poll's catch block; intentional — keeps the poll running through transient failures; not a stub |
| `src/lib/sync/incremental-poll.ts` | 58 | `console.error('bootSyncStateMachine recovery failed', err)` | INFO | Defensive logging in fire-and-forget fallback recovery; correct pattern for maintaining chip visibility during fallback |

No stub indicators found. No `TODO`/`FIXME` placeholders in production code. No hardcoded empty data flowing to renders without a backing data-fetch path.

---

### Human Verification Required

#### 1. Live first-render timing against real Gmail

**Test:** Sign into the app with a real Gmail account that has 30+ days of mail; observe the universe page after consent.
**Expected:** First sender row appears within 5 seconds of the OAuth callback redirect completing.
**Why human:** Live API latency + IndexedDB write time + liveQuery flush are environment-dependent. MSW E2E validates the code path; real timing requires real credentials and a real inbox.

#### 2. Poll cadence and visibilitychange in a live session

**Test:** After initial sync completes, keep the tab focused for 5 minutes, then background it, then re-focus.
**Expected:** Chip flips to "✓ up to date · just now" within 5 minutes of focus. After backgrounding, no poll fires for 30 minutes. Re-focusing triggers a poll within 5 minutes.
**Why human:** Requires real time passage and a live connected session.

#### 3. historyId-404 recovery in a real session

**Test:** After initial sync, open DevTools → Application → IndexedDB → email-node → syncState, change `historyId` to `expired_id`, wait for the next poll or reload.
**Expected:** Chip shows "↻ history expired · re-syncing last 30 days" briefly, then recovers to "✓ up to date".
**Why human:** Requires a live session. The code path is verified by unit test + Playwright E2E (with MSW 404), but real Gmail timing during fallback may differ from test fixtures.

---

### Gaps Summary

No gaps found. All 10 observable truths are verified. The only items requiring human validation are live-timing behaviors (OAuth latency, real poll cadence, real historyId expiry) that are inherently unverifiable without a connected Gmail account.

---

## Test Suite Results

| Gate | Result |
|------|--------|
| `npm test` | 13 files / 74 tests PASSED |
| `npm run check` | 0 errors / 0 warnings |
| `npm run lint` | CLEAN |
| `npm run build` | SUCCESS (1 informational `INEFFECTIVE_DYNAMIC_IMPORT` — known, documented in 02-04-SUMMARY) |
| `npx playwright test` | 6/6 PASSED |

---

_Verified: 2026-05-24T13:58:00Z_
_Verifier: Claude (gsd-verifier)_
