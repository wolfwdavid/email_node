# Phase 2: Persistence & Sync — Research

**Researched:** 2026-05-19
**Domain:** Dexie 4 / IndexedDB, Gmail batch API, SSE streaming, Svelte 5 runes, sync state machines
**Confidence:** HIGH (stack locked; patterns verified against official sources + existing codebase)

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Sync progress UI (D-01 through D-05):**
- Single persistent sync chip in the slim header (extends `HeaderAccount` row). One chip only.
- Active sync shows exact counts: `syncing 12,431 / 87,209`. No percent, no phrase.
- State labels: `idle` → no text; `fetching_recent` → `syncing recent · {done} / {total}`; `fetching_history` → `catching up · {done} / {total}`; `live` → `✓ up to date · {Nm ago}`.
- Backoff chip text: `⚠ rate limited · retrying in 8s` (countdown). HistoryId-404: `↻ history expired · re-syncing last 30 days`. Returns to prior text when resolved.
- Chip is clickable → error-log flyout (D-16). Amber accent during active warning; badge count when log non-empty but no active warning.

**Drawer scope in Phase 2 (D-06 through D-09):**
- `/universe` shows sender-grouped rows (by sender domain). Click row → right-side drawer overlay with domain's thread list.
- Drawer contents: subject · sender display name · relative date · read state (dim) · star state · "Open in Gmail" link per row. No Summarize, no triage, no search, no full-body.
- Drawer: right-side overlay ~400–480px, backdrop dims, Escape/backdrop/× dismissal, one drawer at a time.
- Drawer thread list loads all threads for domain from Dexie via `liveQuery`. Virtualize the list.

**List view evolution (D-10 through D-15):**
- Row content: `{domain} · {count} threads … {relative date}` / `{latest subject}` (two-line rhythm).
- Default sort: most recent activity first.
- List streams in as sync progresses (Dexie liveQuery is source of truth).
- Virtualize main list from the start.
- Empty/loading/error states follow Phase 1 D-16 pattern (skeleton rows, plain error + Retry).
- `/universe` is the only route touched this phase.

**Error log (D-16 through D-19):**
- Errors persist to Dexie `errors` table (rolling 100-entry buffer).
- Chip click → flyout listing ~20 entries + Copy-as-JSON button.
- Logged: terminal Gmail HTTP errors after retries, every backoff entry, every historyId-404 fallback. Not: resolved retries, successful batches, polls.
- Error entry schema (D-18):
  ```ts
  { id: string; ts: number; severity: 'warn'|'error'; kind: 'gmail_http'|'backoff'|'history_fallback'|'dexie'|'sync_internal'; message: string; context: { httpStatus?: number; retryAfterMs?: number; delayMs?: number; endpoint?: string; batchSize?: number; historyId?: string } }
  ```
- Chip accent: muted default → amber during active warning → badge count when log non-empty but resolved.

### Claude's Discretion

- Exact visual design of the chip (icon set, accent shade, micro-animation) provided D-02–D-05 labels stay faithful.
- Dexie schema field types and indexes.
- Drawer animation (slide-in duration/easing), backdrop opacity, focus management beyond Escape-to-close.
- Virtualization library choice (or hand-rolled IntersectionObserver).
- Whether the server→browser stream is true SSE or polled-fetch loop.
- Dexie migration story for v1→v2 schema bumps.
- Internal module boundaries inside `src/lib/sync/` and `src/lib/db/`.

### Deferred Ideas (OUT OF SCOPE)

- Manual re-sync trigger button.
- Initial sync window scope expansion beyond 30 days.
- "Mark errors as reviewed" action.
- Drawer keyboard navigation (J/K through threads).
- Account-mismatch on incremental sync.
- Cache export/import.
- Embeddings, clustering, Claude calls, logos, Threlte canvas (Phases 3–4).
- Triage actions, search, full-thread-body (Phase 5).
- Settings page, full backfill beyond 30 days (Phase 6).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| SYNC-01 | Progressive initial sync — recent 30 days first (visible in 5s), older history streams in background | Plans 02-03, 02-04; batch sizing + SSE recommendation |
| SYNC-02 | Incremental sync via `users.history.list`; poll 5min focused / 30min backgrounded | Plan 02-04; historyId mechanics, visibilityState pattern |
| SYNC-03 | All Gmail calls through backoff client; 429/5xx with 1s/2s/4s/8s/60s + Retry-After; batch endpoint ≤100 IDs | Plan 02-02; backoff design, batch format |
| SYNC-04 | Email metadata persists in IndexedDB via Dexie; never re-fetched if present | Plan 02-01; schema design with upsert-safe indexes |
| SYNC-05 | Every sync stage has explicit loading/empty/error UI; never silent spinners | Cross-cutting; chip contract, liveQuery-driven states |
| SYNC-06 | Sync state persists every batch; resumes from last checkpoint on crash/reload | Plan 02-03; syncState checkpoint fields, resume boot sequence |
| SYNC-07 | historyId invalidation (404) falls back to recent-window re-sync | Plan 02-04; 404 detection and fallback flow |
| READ-01 | Clicking a company node opens side drawer with domain's threads (subject, snippet, date, read, star) | Cross-cutting; drawer component contract, liveQuery query shape |
| READ-02 | All operations are thread-level (threadId via users.threads.modify) | Plan 02-01; schema is thread-keyed (`threadId` as unit) |
| META-04 | Rolling 100-entry error log in Dexie; exportable as JSON from settings | Plan 02-01; errors table design + rolling-100 pruning pattern |
</phase_requirements>

---

## Plan 02-01: Dexie Schema + Reactive Store Layer

### A. Concrete Table Definitions

Install: `npm install dexie`  
Current stable version: Dexie **4.0.x** (4.4 released March 2026 — adds IDB 3.0 `getAll(options)` efficiency; use 4.x, pin at `^4.0.0` or later).

```typescript
// src/lib/db/schema.ts
import Dexie, { type EntityTable } from 'dexie';

// ── Thread-level message metadata ──────────────────────────────────────────
export interface MessageRow {
  threadId: string;           // PK — Gmail threadId (thread-as-unit, per G-05)
  messageId: string;          // Gmail messageId of the "representative" message (most recent)
  senderDomain: string;       // extracted from From header: "stripe.com"
  senderDisplayName: string;  // "Stripe Receipts" or raw address if no name
  subject: string;
  snippet: string;            // first ~200 chars, Gmail-cleaned
  internalDate: number;       // ms epoch — used for all date sorting
  labelIds: string[];         // ['INBOX', 'UNREAD', 'STARRED', ...]
  // Derived flags (materialized from labelIds for fast filtering)
  isRead: boolean;            // !labelIds.includes('UNREAD')
  isStarred: boolean;         // labelIds.includes('STARRED')
}

// ── Sync state checkpoint ──────────────────────────────────────────────────
export interface SyncStateRow {
  id: 1;                      // singleton: always id=1
  phase: 'idle' | 'fetching_recent' | 'fetching_history' | 'live';
  historyId: string | null;   // the baseline historyId from /api/sync/start
  // fetching_recent checkpoint
  recentPageToken: string | null;   // Gmail pageToken for next list page; null = done
  recentDone: number;               // count of threads written so far
  recentTotal: number | null;       // resultSizeEstimate from first list response
  // fetching_history checkpoint (Phase 6 scope — reserved, null in Phase 2)
  historyPageToken: string | null;
  historyDone: number;
  historyTotal: number | null;
  // freshness
  lastSuccessfulPollAt: number | null;  // ms epoch — drives "N ago" chip text
  lastAttemptedAt: number | null;
}

// ── Rolling error log (META-04) ────────────────────────────────────────────
export interface ErrorRow {
  id: string;                 // ULID or `${Date.now()}-${nanoid(6)}`
  ts: number;                 // ms epoch
  severity: 'warn' | 'error';
  kind:
    | 'gmail_http'
    | 'backoff'
    | 'history_fallback'
    | 'dexie'
    | 'sync_internal';
  message: string;
  context: {
    httpStatus?: number;
    retryAfterMs?: number;
    delayMs?: number;
    endpoint?: string;
    batchSize?: number;
    historyId?: string;
  };
}

// ── Database class ─────────────────────────────────────────────────────────
export class EmailNodeDB extends Dexie {
  messages!: EntityTable<MessageRow, 'threadId'>;
  syncState!: EntityTable<SyncStateRow, 'id'>;
  errors!: EntityTable<ErrorRow, 'id'>;

  constructor() {
    super('email-node');

    // v1 — Phase 2 tables only.
    // Phase 3 adds: embeddings, clusters, companyNodes (version 2).
    // Phase 4 adds: logos (version 3).
    // Bump version each time. Never modify a past version block.
    this.version(1).stores({
      // Indexes: primary key + every field you filter/sort on.
      // [senderDomain+internalDate] — compound index for the grouped-list query
      //   (all threads for a domain ordered by date — drawer query).
      // internalDate — for sorting the materialized sender-group projection.
      messages: 'threadId, senderDomain, internalDate, [senderDomain+internalDate]',
      syncState: 'id',   // singleton — no additional indexes needed
      errors: 'id, ts',  // ts index for pruning oldest entries
    });
  }
}

export const db = new EmailNodeDB();
```

**Key design decisions:**

1. **`threadId` as primary key**, not `messageId`. Gmail conversation model: one thread = one node entry. Matches READ-02 and G-05.
2. **Compound index `[senderDomain+internalDate]`** enables the drawer query: `db.messages.where('[senderDomain+internalDate]').between([domain, 0], [domain, Infinity])` without a full-table scan.
3. **`senderDomain` index** (alone) enables the sender-grouped list `orderBy` query pattern.
4. **`internalDate` index** (alone) enables global date sort for the "most-recent activity per domain" projection.
5. **`syncState` singleton** (id=1 always): simpler than a keyed table; one row, always upserted. `db.syncState.put({ id: 1, ...fields })` is atomic.
6. **`errors` ts index**: `db.errors.orderBy('ts').limit(100)` for the flyout; `db.errors.orderBy('ts').first()` for the oldest-eviction prune.

**Rolling-100 enforcement — cheap pattern:**

```typescript
// src/lib/db/errors.ts
export async function appendError(row: Omit<ErrorRow, 'id'>): Promise<void> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await db.transaction('rw', db.errors, async () => {
    await db.errors.put({ id, ...row });
    const count = await db.errors.count();
    if (count > 100) {
      // Evict oldest. orderBy('ts') is O(log n) via IDB index — not a full scan.
      const oldest = await db.errors.orderBy('ts').first();
      if (oldest) await db.errors.delete(oldest.id);
    }
  });
}
```

This keeps the buffer at exactly 100. One transaction, two index reads, one delete. Acceptable at Phase 2 scale.

**Migration story (Phase 3 will do this):**

```typescript
// When Phase 3 lands, add version 2 BELOW version 1 — never touch the v1 block:
this.version(2).stores({
  messages: 'threadId, senderDomain, internalDate, [senderDomain+internalDate]',
  syncState: 'id',
  errors: 'id, ts',
  embeddings: 'messageId',       // Phase 3 adds
  clusters: 'id',                // Phase 3 adds
  companyNodes: 'domain',        // Phase 3 adds
}).upgrade(tx => {
  // Data migrations here if needed (e.g., populate new fields).
  // For additive-only Phase 3 tables, upgrade() can be omitted.
});
```

Rule: each phase bumps the version number by 1. Never mutate a past version block (Dexie throws if you do).

---

### B. Svelte 5 Runes + Dexie liveQuery Wrapper

**Context:** `liveQuery()` returns an object that satisfies the Svelte Store Contract (it implements `.subscribe()`). In Svelte 5 with runes, you can use the `$` store-subscription prefix **directly in templates** (`{$query}`), but inside script blocks with runes you need either `fromStore()` or a thin wrapper.

The confirmed working pattern (verified from official Dexie docs and community discussion — MEDIUM confidence; regression #12341 is closed):

```typescript
// src/lib/db/stores.ts
// Usage in .svelte files: import and call inside $derived or use directly in template.

import { liveQuery } from 'dexie';
import { fromStore } from 'svelte/store';
import { db } from './schema';
import type { MessageRow } from './schema';

/**
 * Returns a Svelte 5 rune-compatible reactive value for a domain's threads,
 * sorted by internalDate descending (most recent first).
 *
 * Usage in a .svelte component (inside <script> with runes):
 *   const threads = domainThreads(domain);
 *   // threads.current is reactive via fromStore
 *
 * Or in a template with $-prefix (simpler):
 *   let query = liveQuery(...)
 *   {#each ($query ?? []) as t}
 */
export function domainThreads(domain: string) {
  const store = liveQuery(() =>
    db.messages
      .where('[senderDomain+internalDate]')
      .between([domain, 0], [domain, Infinity])
      .reverse()   // descending date
      .toArray()
  );
  return fromStore(store);  // fromStore returns { current: T } that is $state-reactive
}

/**
 * Materialized sender-group projection for the main list.
 * Returns array of { domain, threadCount, latestActivity, latestSubject }
 * sorted by latestActivity descending.
 *
 * This is computed in one liveQuery (not two steps) to stay reactive.
 */
export function senderGroups() {
  const store = liveQuery(async () => {
    const all = await db.messages
      .orderBy('internalDate')
      .reverse()
      .toArray();

    const map = new Map<string, {
      domain: string;
      threadCount: number;
      latestActivity: number;
      latestSubject: string;
      latestSenderDisplayName: string;
    }>();

    for (const row of all) {
      const existing = map.get(row.senderDomain);
      if (!existing) {
        map.set(row.senderDomain, {
          domain: row.senderDomain,
          threadCount: 1,
          latestActivity: row.internalDate,
          latestSubject: row.subject,
          latestSenderDisplayName: row.senderDisplayName,
        });
      } else {
        existing.threadCount++;
        // latestActivity already set by the first row seen (list is date-desc)
      }
    }

    return Array.from(map.values()); // already sorted by latestActivity desc
  });
  return fromStore(store);
}

/**
 * Sync state reactive value.
 */
export function syncStateStore() {
  const store = liveQuery(() => db.syncState.get(1));
  return fromStore(store);
}

/**
 * Recent errors for flyout (most recent 20).
 */
export function recentErrors(limit = 20) {
  const store = liveQuery(() =>
    db.errors.orderBy('ts').reverse().limit(limit).toArray()
  );
  return fromStore(store);
}
```

**In a `.svelte` component:**

```svelte
<script lang="ts">
  import { senderGroups, syncStateStore } from '$lib/db/stores';

  const groups = senderGroups();      // groups.current is reactive
  const syncState = syncStateStore(); // syncState.current is reactive
</script>

{#each (groups.current ?? []) as group (group.domain)}
  <!-- sender row -->
{/each}
```

**Why `fromStore()` instead of the `$`-prefix pattern:**
- `fromStore()` (imported from `'svelte/store'`, available in Svelte 5.x) converts a Svelte Store into a rune-compatible reactive object. `value.current` is reactive. This is the canonical Svelte 5 path.
- The `$liveQuery` template prefix also works in templates but breaks in rune-mode script blocks. `fromStore` works in both.
- Confidence: MEDIUM — this pattern is community-confirmed but Dexie does not have an official Svelte 5 docs page. The `fromStore` API is stable Svelte 5 API (HIGH confidence from Svelte docs).

---

### C. Sender-Grouped List — Query Shape Recommendation

**At Phase 2 scale (30-day window, ~500–2k threads, ~50–200 unique domains):**

**Recommendation: compute the projection in `liveQuery` (no materialized table).**

Rationale:
- A full scan of 2k rows and group-by in JS takes <5ms. Not a bottleneck.
- Eliminates a `companyNodes` write step in Phase 2 (Phase 3 adds that table properly when clustering needs it).
- `liveQuery` re-runs whenever any `messages` row changes → projection stays live automatically. No second Dexie write needed.
- Phase 3 will replace this with a proper `companyNodes` table (once cluster assignment and logo data join the projection). The reactive store wrapper interface stays the same; the implementation swaps under the hood.

**At full-backfill scale (Phase 6, potentially 50k–100k threads):**
- A full scan of 100k rows will take ~50ms in JS — noticeable but not catastrophic in a background `liveQuery`.
- Migration path at that point: materialize `companyNodes` in Phase 3, update `senderGroups()` to query that table instead.
- Do not pre-optimize in Phase 2.

---

## Plan 02-02: Gmail Proxy Client (Batch + Backoff)

### A. Gmail Batch Endpoint Mechanics

**Endpoint:** `POST https://www.googleapis.com/batch/gmail/v1`

**Hard limits:**
- Max 100 sub-requests per batch request (per official docs).
- Google recommends ≤50 per batch for reliability. **Use 50 as the production default** to give headroom.
- Each sub-request counts separately toward API quota.

**Request format (multipart/mixed):**

```
POST https://www.googleapis.com/batch/gmail/v1
Authorization: Bearer {access_token}
Content-Type: multipart/mixed; boundary=batch_boundary_001

--batch_boundary_001
Content-Type: application/http
Content-ID: <item1>

GET /gmail/v1/users/me/messages/{messageId}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date
Accept: application/json

--batch_boundary_001
Content-Type: application/http
Content-ID: <item2>

GET /gmail/v1/users/me/messages/{messageId2}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date
Accept: application/json

--batch_boundary_001--
```

Key rules:
- URL must be **path-only** (no `https://...` prefix) inside each sub-request.
- `Content-ID` is optional but invaluable: the response part gets `Content-ID: <response-item1>`. Enables correlating responses to requests even when sub-request ordering may differ.
- `Authorization` header goes on the **outer** request only. Sub-requests inherit it.

**Response parsing:**

```
HTTP/1.1 200 OK
Content-Type: multipart/mixed; boundary=batch_response_boundary

--batch_response_boundary
Content-Type: application/http
Content-ID: <response-item1>

HTTP/1.1 200 OK
Content-Type: application/json

{"id":"...","threadId":"...","labelIds":[...],"payload":{"headers":[...]}}

--batch_response_boundary
Content-Type: application/http
Content-ID: <response-item2>

HTTP/1.1 404 Not Found
...
--batch_response_boundary--
```

Each sub-request has its own status code. A 404 for one message does not fail the batch.

**Use raw `fetch`, not `googleapis` batch wrapper.** The `googleapis` client's batch API (`google.newBatch()`) is awkward to type and harder to control. A hand-rolled ~60-line batch builder is cleaner, fully typed, and gives direct control over boundary parsing. This aligns with `CLAUDE.md` §3 guidance: "for the hot loop (batch get), direct REST via `fetch` is fine."

**Fields to request per metadata message:**

```
format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date
```

This returns `id`, `threadId`, `labelIds`, `snippet`, `internalDate`, and the three headers. No body. Exactly what the `MessageRow` needs.

**Also needed: `users.messages.list` paging:**

```
GET /gmail/v1/users/me/messages?q=newer_than:30d&maxResults=500
```

- Returns `messages[].id` (messageId) and `messages[].threadId`, plus `nextPageToken` and `resultSizeEstimate`.
- `resultSizeEstimate` is the number to show in the chip as `total` (it's an estimate, Gmail says so — accurate enough for UX).
- `maxResults` up to 500 per page. Use 500 to minimize list-phase API calls.
- Iterate `pageToken` until exhausted; each page adds to the batch queue.

**Recommendation: use `users.messages.list`, not `users.threads.list`.**

Rationale: `messages.list` returns both `messageId` and `threadId` in one call, which is the key pairing needed for the batch fetch. `threads.list` only returns `threadId` and requires a separate `threads.get` per thread to get message headers — slower. With `messages.list`, you get the message IDs, batch-fetch metadata, then deduplicate by `threadId` keeping the most recent `internalDate` per thread. This deduplication is a simple in-memory group-by before the Dexie write.

### B. Backoff Design

**Backoff schedule (locked):** 1s → 2s → 4s → 8s → 60s. Honor `Retry-After` header if present (it overrides the schedule).

**Where state lives:** a single `BackoffController` class instance shared across the sync loop. Not per-endpoint (single-user app, one sync loop at a time). The controller is held in module scope so the chip can subscribe to its state.

```typescript
// src/lib/sync/backoff.ts
export type BackoffState =
  | { status: 'idle' }
  | { status: 'backing_off'; delayMs: number; retryAt: number; attempt: number };

type Listener = (state: BackoffState) => void;

const SCHEDULE_MS = [1000, 2000, 4000, 8000, 60_000];
const MAX_ATTEMPTS = 5; // after 5 retries (60s cap hit), emit terminal error

export class BackoffController {
  private attempt = 0;
  private state: BackoffState = { status: 'idle' };
  private listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private emit(s: BackoffState) {
    this.state = s;
    for (const fn of this.listeners) fn(s);
  }

  /** Returns a promise that resolves after the backoff delay.
   *  Throws BackoffExhaustedError if max attempts exceeded. */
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
    await new Promise<void>(resolve => setTimeout(resolve, delayMs));
    this.emit({ status: 'idle' });
  }

  reset() {
    this.attempt = 0;
    this.emit({ status: 'idle' });
  }
}

export class BackoffExhaustedError extends Error {
  constructor() { super('backoff_exhausted'); this.name = 'BackoffExhaustedError'; }
}

// Module-level singleton — shared across the sync loop and chip subscription.
export const backoff = new BackoffController();
```

**Distinguishing 429 from 5xx:**
- `429 Too Many Requests` → rate-limited. Extract `Retry-After` header (seconds, not ms — multiply by 1000). Log `kind: 'backoff'` to errors. Retry same request.
- `5xx` → transient server error. Same backoff schedule applies (same treatment per SYNC-03). Log `kind: 'gmail_http'` with `httpStatus`.
- `401` → token expired mid-sync. Throw `InvalidGrantError` (already handled by `withInvalidGrantRecovery` in `client.ts`) → state machine transitions to `idle`, surface reconnect UI.
- `404` on `history.list` → historyId expired. Separate path (Plan 02-04). Log `kind: 'history_fallback'`.

**Terminal error threshold:** after `BackoffExhaustedError` (5 retries, last at 60s), log a `severity: 'error'` entry and transition state machine to an error state. The chip shows a red/error accent. User must manually retry or reconnect.

**Batch-level error handling:** individual sub-request failures within a batch (404 for a single message, e.g., deleted between list and fetch) are not terminal. Log if desired but do not retry the whole batch. Only the outer HTTP error (429, 5xx on the batch request itself) triggers backoff.

### C. Error-Log Emission Helpers

```typescript
// src/lib/sync/emit-error.ts
import { appendError } from '$lib/db/errors';
import type { ErrorRow } from '$lib/db/schema';

export async function logBackoff(delayMs: number, retryAfterMs?: number) {
  await appendError({
    ts: Date.now(),
    severity: 'warn',
    kind: 'backoff',
    message: `Rate limited — backing off ${delayMs}ms`,
    context: { delayMs, retryAfterMs },
  });
}

export async function logGmailError(httpStatus: number, endpoint: string, batchSize?: number) {
  await appendError({
    ts: Date.now(),
    severity: 'error',
    kind: 'gmail_http',
    message: `Gmail ${httpStatus} from ${endpoint}`,
    context: { httpStatus, endpoint, batchSize },
  });
}

export async function logHistoryFallback(historyId: string) {
  await appendError({
    ts: Date.now(),
    severity: 'warn',
    kind: 'history_fallback',
    message: `historyId ${historyId} expired — falling back to 30-day re-sync`,
    context: { historyId },
  });
}
```

---

## Plan 02-03: Initial 30-Day Progressive Sync

### A. State Machine

States and transitions (authoritative per ARCHITECTURE.md §4):

```
idle
  ↓ [boot with empty syncState OR historyId-404 fallback]
fetching_recent
  ↓ [recent list + batch loop complete]
fetching_history    ← Phase 6 scope; state exists but loop body is a no-op in Phase 2
  ↓ [history done OR Phase 2 skips immediately]
live
  ↓ [interval tick, visibilityState-aware]
  → live (incremental poll via history.list)
  
Any state → idle: auth error (InvalidGrantError)
Any state: rate_limit event → backoff.wait() inline; stays in same state
```

The state machine lives in `src/lib/sync/state-machine.ts`. It owns the outer loop. The `SyncStateRow` in Dexie is the persisted mirror — written after every batch.

### B. Initial Sync Step-by-Step

**Step 1: Boot check (on every `/universe` page load)**

```typescript
const syncState = await db.syncState.get(1);

if (!syncState || syncState.phase === 'idle') {
  // Cold start: call POST /api/sync/start to get baseline historyId.
  // Server calls gmail.users.getProfile() to get current historyId.
  // Write to Dexie: { id: 1, phase: 'fetching_recent', historyId, recentDone: 0, ... }
  await startFetchingRecent();
} else if (syncState.phase === 'fetching_recent') {
  // Resume from checkpoint: recentPageToken tells us where to continue.
  await resumeFetchingRecent(syncState);
} else if (syncState.phase === 'fetching_history') {
  // Phase 2: skip to live immediately (no history backfill until Phase 6).
  await transitionToLive();
} else if (syncState.phase === 'live') {
  // Already synced; go straight to incremental poll.
  await startIncrementalPoll();
}
```

**Step 2: `users.messages.list` paging (the list phase)**

```
GET /gmail/v1/users/me/messages?q=newer_than:30d&maxResults=500&labelIds=INBOX
```

- First response includes `resultSizeEstimate` → write to `syncState.recentTotal`. Chip now shows `syncing recent · 0 / 4,231`.
- Collect all message IDs from first page without waiting for all pages (start batch-fetching immediately on first 50 IDs while continuing to page).
- On each page response, write `syncState.recentPageToken = response.nextPageToken` to checkpoint it. If tab closes, reopening resumes at the right page.

**Step 3: Batch-fetch metadata (the hot loop)**

```
POST https://www.googleapis.com/batch/gmail/v1
```

- Batch size: **50 messages per batch** (Google's recommended limit; below the hard 100 limit).
- **First batch: use 10 messages** to get the first render within 5 seconds of auth. After writing these 10 to Dexie and emitting to `liveQuery`, the reactive list renders immediately. Then resume normal 50-batch cadence.
- Inter-batch pause: 250ms minimum (PITFALLS G-01; 250 quota-units/sec burst limit). A batch of 50 metadata fetches consumes 50 quota units; 250ms gap ensures ≤200 units/sec.
- On 429 or 5xx: `await backoff.wait(retryAfterMs)`, then retry same batch.
- On success: parse multipart response, deduplicate by `threadId` (keep row with highest `internalDate`), write to Dexie via `db.messages.bulkPut(batch)`.

**Step 4: Per-batch Dexie write + checkpoint (atomic)**

```typescript
await db.transaction('rw', db.messages, db.syncState, async () => {
  await db.messages.bulkPut(parsedBatch);
  await db.syncState.put({
    id: 1,
    ...currentState,
    recentDone: currentState.recentDone + parsedBatch.length,
    recentPageToken: nextPageToken ?? null,
    lastAttemptedAt: Date.now(),
  });
});
```

Wrapping both writes in a transaction makes checkpoint + data atomic. If the tab closes mid-transaction, IndexedDB rolls it back — the checkpoint stays at the last committed point. On resume, the batch re-fetches only from the checkpoint, not from zero.

### C. SSE vs Polled-Fetch Recommendation

**Recommendation: polled-fetch loop (not SSE).**

Rationale:
- The sync loop runs entirely in the browser (in-page async loop, per CLAUDE.md §8). There is no server-side streaming of Gmail data to the browser — the browser drives the loop by calling server routes per batch.
- SSE would require the server to hold a long-lived connection and stream Gmail batch responses, adding server-side state that SvelteKit's stateless route model doesn't naturally support.
- The pattern is: browser → `POST /api/gmail/batch-get` (IDs) → server fetches from Gmail → returns JSON batch to browser → browser writes to Dexie → loop continues. Each round-trip is one regular HTTP response.
- The chip's progress count updates reactively via `liveQuery` on `syncState` — no streaming needed for UI feedback. The count increments on every Dexie write.
- Polled-fetch is simpler to resume after crash (no SSE reconnection logic needed; just check `syncState` and continue the loop from the checkpoint).

**The "stream" in the architecture description refers to the data appearing progressively in the list** — not an HTTP stream. That progressive appearance is driven by `liveQuery` re-firing as each Dexie batch write lands.

### D. Resume-After-Crash — Concrete Steps

On app boot (inside `/universe` page's `onMount` or equivalent):

1. Read `db.syncState.get(1)`.
2. If `phase === 'fetching_recent'` and `recentPageToken !== null`:
   - Resume the `users.messages.list` paging from `recentPageToken`.
   - `recentDone` is already correct (reflects what was written to Dexie before the crash).
   - The batch loop continues from the next page of IDs.
3. If `phase === 'fetching_recent'` and `recentPageToken === null`:
   - The list phase finished (all IDs collected) but batch-fetch was incomplete.
   - This scenario requires tracking the set of IDs already in Dexie. Simplest approach: restart the list phase from scratch for the 30-day window; `bulkPut` will upsert (no-op for already-present threads). The overhead is one `messages.list` re-page (cheap) plus batch-fetches only for IDs not yet in Dexie (check with `db.messages.bulkGet(ids)` before sending to batch).
   - Alternative (simpler but slightly redundant): always restart the list phase; `bulkPut` idempotency handles duplicates. For typical 30-day windows (hundreds to low thousands), the redundant fetches are acceptable.
   - **Use the simpler approach**: restart list phase; `bulkPut` is idempotent. Filter out IDs already in Dexie before batching to avoid unnecessary API calls.
4. Chip shows the resume state immediately: `syncing recent · {recentDone} / {recentTotal}`.

---

## Plan 02-04: Incremental Sync via `history.list`

### A. `startHistoryId` Source

The baseline `historyId` is fetched **once** during the very first sync boot, from `gmail.users.getProfile()` (server call via `/api/sync/start`). It's stored in `syncState.historyId`. This `historyId` represents the mailbox state at the moment sync began — not at sync completion (which would miss mail that arrived during the initial 30-day sync).

On subsequent app loads: read `historyId` from `syncState` — no server call needed.

**Which API call:** `GET /gmail/v1/users/me/history?startHistoryId={id}&historyTypes=messageAdded&historyTypes=labelsAdded&historyTypes=labelsRemoved`

### B. History Record Types Phase 2 Cares About

| History type | What happens | Phase 2 action |
|---|---|---|
| `messageAdded` | New email arrived | Fetch metadata for new messageId, upsert into `db.messages` |
| `labelsAdded` | Read/star/archive action applied (from another client) | Update `labelIds`, `isRead`, `isStarred` on existing `MessageRow` |
| `labelsRemoved` | Unread/unstar | Same as labelsAdded, opposite direction |
| `messageDeleted` | Message trashed/deleted | Mark row in Dexie (or delete — Phase 5 decides; Phase 2 can ignore for now) |

Phase 2 scope: handle `messageAdded` and label changes. Skip `messageDeleted` (Phase 5 triage scope).

After applying all deltas: update `syncState.historyId` to the `historyId` returned by the last `history.list` response page. This is the new baseline.

### C. Poll Cadence Implementation

```typescript
// src/lib/sync/incremental-poll.ts
let pollTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleNextPoll() {
  const focused = document.visibilityState === 'visible';
  const intervalMs = focused ? 5 * 60_000 : 30 * 60_000;
  pollTimer = setTimeout(async () => {
    await runIncrementalPoll();
    scheduleNextPoll(); // reschedule after each poll completes
  }, intervalMs);
}

document.addEventListener('visibilitychange', () => {
  // Cancel current timer and reschedule with new cadence.
  if (pollTimer) clearTimeout(pollTimer);
  scheduleNextPoll();
});
```

This approach (timer rescheduled after each poll completion, reset on visibility change) ensures:
- No overlapping polls.
- Immediate cadence adjustment when tab gains/loses focus.
- No tight loop when `history.list` takes a while.

### D. `historyId`-404 Fallback Flow

`users.history.list` returns `404` when the stored `historyId` is older than Gmail retains (~7 days offline). Detection:

```typescript
const resp = await fetch(`/api/gmail/history?historyId=${historyId}`);
if (resp.status === 404) {
  // 1. Log history_fallback error.
  await logHistoryFallback(historyId);
  // 2. Transition chip to: "↻ history expired · re-syncing last 30 days"
  await db.syncState.put({ id: 1, ...state, phase: 'fetching_recent',
    recentPageToken: null, recentDone: 0 });
  // 3. Fetch a fresh historyId baseline.
  const newHistoryId = await fetchFreshHistoryId();
  // 4. Run recent-window re-sync (same as initial sync, but bulkPut upserts handle existing rows).
  await startFetchingRecent(newHistoryId);
  return;
}
```

After the re-sync completes, `phase` transitions back to `live` and polling resumes normally.

---

## Cross-Cutting: Sender-Grouped List & Virtualization

### Sender-Grouped List — Access Patterns

**Main list query:** "give me all unique sender domains sorted by their most recent thread's `internalDate` descending."

No Dexie index does this in a single IDB range query because the sort key (`max(internalDate)` per domain group) is derived. Options:

1. **Full scan + in-memory group-by** (recommended for Phase 2): `db.messages.orderBy('internalDate').reverse().toArray()` returns all rows sorted by date. One pass groups by domain, keeping only the first occurrence per domain (since list is date-desc, first = most recent). O(n) but n ≤ 2k in Phase 2. Fast enough.
2. **Materialized `companyNodes` table** (Phase 3+): write aggregates there on each batch. More complex, needed at 100k scale.

Use option 1 in Phase 2. The `senderGroups()` function in the reactive store layer implements this.

**Per-domain drawer query:** "give me all threads for domain X, sorted by date descending."

This is exactly the compound index `[senderDomain+internalDate]`. Query:

```typescript
db.messages
  .where('[senderDomain+internalDate]')
  .between([domain, Dexie.minKey], [domain, Dexie.maxKey])
  .reverse()
  .toArray()
```

O(log n + k) where k = threads for that domain. Fast at any scale.

### Virtualization Library Choice

**Recommendation: `@humanspeak/svelte-virtual-list` (v0.4.6, released March 2026).**

Rationale:
- Explicitly built for Svelte 5 (snippets, `$state`). The official `@sveltejs/svelte-virtual-list` (3.0.1) is 6 years old and Svelte 4 only.
- Supports dynamic item heights (drawer rows with varying subject lengths benefit from this).
- Has test coverage (Vitest + Playwright), TypeScript support, active maintenance.
- Simple API: pass `items` array, use `{#snippet renderItem(item)}`.

**Install:** `npm install @humanspeak/svelte-virtual-list`

Use for **both** the main sender-group list and the drawer thread list.

**Anti-pattern to avoid:** `@sveltejs/svelte-virtual-list` — Svelte 4 only, 6 years unmaintained.

```svelte
<!-- Example usage in SenderList.svelte -->
<script lang="ts">
  import SvelteVirtualList from '@humanspeak/svelte-virtual-list';
  import { senderGroups } from '$lib/db/stores';
  const groups = senderGroups();
</script>

<SvelteVirtualList items={groups.current ?? []}>
  {#snippet renderItem(group)}
    <SenderRow {group} />
  {/snippet}
</SvelteVirtualList>
```

---

## Cross-Cutting: Sync Chip + Error-Log Flyout

### Sync Chip — Component Contract

The `<SyncChip>` component subscribes to two reactive sources:

```typescript
// Data shape the chip subscribes to:
interface ChipViewModel {
  // From syncState.current (via syncStateStore())
  phase: 'idle' | 'fetching_recent' | 'fetching_history' | 'live';
  recentDone: number;
  recentTotal: number | null;
  lastSuccessfulPollAt: number | null;

  // From backoff.subscribe()
  backoffState: BackoffState;  // { status: 'idle' } | { status: 'backing_off', delayMs, retryAt }

  // Derived from backoffState + error log
  activeWarning: 'rate_limited' | 'history_fallback' | null;

  // From recentErrors(0).current — count of all errors
  errorCount: number;
}
```

The chip computes its display text from `ChipViewModel` inline:

| Condition | Text | Accent |
|---|---|---|
| `phase === 'idle'` | (no text, just dot) | muted |
| `phase === 'fetching_recent'` | `syncing recent · {done} / {total ?? '?'}` | muted |
| `phase === 'fetching_history'` | `catching up · {done} / {total ?? '?'}` | muted |
| `phase === 'live'` | `✓ up to date · {relativeDate(lastSuccessfulPollAt)}` | muted |
| `backoffState.status === 'backing_off'` | `⚠ rate limited · retrying in {countdown}s` | amber |
| `activeWarning === 'history_fallback'` | `↻ history expired · re-syncing last 30 days` | amber |
| `errorCount > 0 && !activeWarning` | previous text + badge `{errorCount}` | muted + badge |

The countdown tick for the backoff requires a `setInterval` that runs while `backoffState.status === 'backing_off'`. Clear interval when status returns to `idle`. The interval reads `backoffState.retryAt - Date.now()` and updates local state every 1s.

**Recommended composition:** `<SyncChip>` is inserted into `(app)/+layout.svelte`'s header row alongside `<HeaderAccount>`. It does not live inside `HeaderAccount.svelte` (keeps concerns separate). The chip initializes the sync loop on mount (or the sync loop is initialized in `(app)/+layout.ts` and the chip just subscribes).

### Error-Log Flyout — Contract

The flyout is a separate component (`<ErrorFlyout>`) conditionally rendered when `chipClicked === true`. It receives:

```typescript
interface FlyoutProps {
  errors: ErrorRow[];  // recentErrors(20).current — most recent 20
  onClose: () => void;
}
```

The "Copy as JSON" button:

```typescript
const allErrors = await db.errors.orderBy('ts').reverse().toArray();
await navigator.clipboard.writeText(JSON.stringify(allErrors, null, 2));
```

Position: anchored to chip (CSS `position: absolute`, chip wrapper has `position: relative`).

---

## Validation Architecture

> Nyquist validation is enabled (`workflow.nyquist_validation: true` in `.planning/config.json`).

### Test Framework

| Property | Value |
|---|---|
| Framework | Vitest 4.1.6 (already installed) |
| Config file | `vite.config.ts` — `test.include: ['src/**/*.{test,spec}.{js,ts}']`, `environment: 'node'` |
| Quick run | `npm test` (`vitest --run`) |
| Full suite | `npm test && npm run test:e2e` |
| E2E | Playwright 1.60.0 (already installed) |

**Note:** The current `vite.config.ts` sets `environment: 'node'`. Tests that use Dexie (IndexedDB) require `environment: 'jsdom'` or `'happy-dom'`. Phase 2's Dexie tests will need either:
- A `// @vitest-environment happy-dom` docblock per file, or
- A separate Vitest workspace config for `src/lib/db/**`.
- **Recommendation:** add `happy-dom` as a dev dependency and use the docblock pattern per test file. Do not change the global environment (server tests need `node`).

Install: `npm install -D happy-dom`

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| SYNC-01 | First render within 5s after auth | E2E smoke | `npm run test:e2e -- --grep "first render"` | ❌ Wave 0 |
| SYNC-02 | Poll 5min focused / 30min backgrounded | Unit (timer mock) | `npm test -- src/lib/sync/incremental-poll.test.ts` | ❌ Wave 0 |
| SYNC-03 | Backoff schedule 1s/2s/4s/8s/60s | Unit | `npm test -- src/lib/sync/backoff.test.ts` | ❌ Wave 0 |
| SYNC-03 | Retry-After honored | Unit | `npm test -- src/lib/sync/backoff.test.ts` | ❌ Wave 0 |
| SYNC-03 | Batch endpoint ≤100 IDs per request | Unit | `npm test -- src/lib/server/gmail/batch-client.test.ts` | ❌ Wave 0 |
| SYNC-04 | `bulkPut` idempotent — no re-fetch if present | Integration | `npm test -- src/lib/db/messages.test.ts` | ❌ Wave 0 |
| SYNC-05 | Chip text for each state | Unit (component) | `npm test -- src/lib/components/SyncChip.test.ts` | ❌ Wave 0 |
| SYNC-06 | Checkpoint persists after each batch | Integration | `npm test -- src/lib/sync/state-machine.test.ts` | ❌ Wave 0 |
| SYNC-06 | Resume-after-crash reads checkpoint | Integration | `npm test -- src/lib/sync/state-machine.test.ts` | ❌ Wave 0 |
| SYNC-07 | history.list 404 → fallback flow | Integration | `npm test -- src/lib/sync/incremental-poll.test.ts` | ❌ Wave 0 |
| READ-01 | Drawer opens with domain threads | E2E | `npm run test:e2e -- --grep "drawer"` | ❌ Wave 0 |
| META-04 | Rolling 100-entry buffer prune | Unit | `npm test -- src/lib/db/errors.test.ts` | ❌ Wave 0 |
| META-04 | Copy-as-JSON flyout | E2E | `npm run test:e2e -- --grep "error flyout"` | ❌ Wave 0 |

### Unit Test Seams (most critical — 80% of test value)

**Backoff schedule math (`src/lib/sync/backoff.test.ts`):**
- Input: attempt 0–4. Output: 1s, 2s, 4s, 8s, 60s delays. Use `vi.useFakeTimers()`.
- Input: `Retry-After: 30` header. Output: 30s delay overrides schedule.
- Input: 6 consecutive failures. Output: `BackoffExhaustedError` on attempt 5, attempt counter resets.

**State machine transitions (`src/lib/sync/state-machine.test.ts`):**
- `idle` + empty syncState → `fetching_recent`.
- `fetching_recent` + all pages done → `live` (Phase 2 skips `fetching_history`).
- Any state + `InvalidGrantError` → `idle`.
- `live` + historyId-404 → `fetching_recent` (fallback).

**Error buffer pruning (`src/lib/db/errors.test.ts`):**
- Insert 101 errors → count stays at 100.
- Oldest-by-ts is the evicted entry.
- Requires `// @vitest-environment happy-dom` and a fresh Dexie instance per test (use `dexie.delete()` in `afterEach`).

**Incremental poll cadence (`src/lib/sync/incremental-poll.test.ts`):**
- `visibilityState === 'visible'` → 5min timer scheduled.
- `visibilitychange` to hidden → timer cancelled and rescheduled at 30min.
- Use `vi.useFakeTimers()` + `vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: ... })`.

### Integration Test Seams (MSW mocked Gmail → Dexie)

**MSW handlers needed for Phase 2 (`src/mocks/handlers.ts`):**

```typescript
// users.messages.list — deterministic fixture
http.get('https://gmail.googleapis.com/gmail/v1/users/me/messages', ({ request }) => {
  const url = new URL(request.url);
  const q = url.searchParams.get('q');
  if (q?.includes('newer_than:30d')) {
    return HttpResponse.json({
      messages: fixture_30d_messages,  // array of {id, threadId}
      resultSizeEstimate: fixture_30d_messages.length,
    });
  }
  return HttpResponse.json({ messages: [] });
});

// /batch/gmail/v1 — returns multipart fixture
http.post('https://www.googleapis.com/batch/gmail/v1', async () => {
  return new HttpResponse(
    buildMultipartResponse(fixture_message_metadata_batch),
    { headers: { 'Content-Type': 'multipart/mixed; boundary=batch_boundary' } }
  );
});

// users.history.list — normal response
http.get('https://gmail.googleapis.com/gmail/v1/users/me/history', ({ request }) => {
  const url = new URL(request.url);
  const historyId = url.searchParams.get('startHistoryId');
  if (historyId === 'expired_id') {
    return new HttpResponse(null, { status: 404 });
  }
  return HttpResponse.json({ history: [], historyId: 'new_history_id' });
});
```

**Integration test: backoff against 429 mock:**

```typescript
// Mock returns 429 twice, then 200
let callCount = 0;
http.post('https://www.googleapis.com/batch/gmail/v1', () => {
  callCount++;
  if (callCount <= 2) return new HttpResponse(null, { status: 429, headers: { 'Retry-After': '1' } });
  return HttpResponse.json(/* success */);
});
// Verify: 3 total calls made, 2 error-log entries (backoff kind), final result succeeds.
```

**Integration test: resume-after-crash:**

```typescript
// 1. Set syncState to mid-sync: phase='fetching_recent', recentPageToken='page2', recentDone=50
await db.syncState.put({ id: 1, phase: 'fetching_recent', recentPageToken: 'page2', recentDone: 50, ... });
// 2. Boot the state machine.
await bootSyncStateMachine();
// 3. Verify: messages.list was called with pageToken='page2' (not from scratch).
// 4. Verify: recentDone continues from 50, not from 0.
```

### E2E Test Seams (Playwright)

**`tests/e2e/sync.spec.ts`:**

```typescript
test('first thread visible within 5s of auth', async ({ page }) => {
  await page.goto('/universe');
  // Assumes auth is mocked/pre-seeded via test cookies.
  const firstRow = page.locator('[data-testid="sender-row"]').first();
  await expect(firstRow).toBeVisible({ timeout: 5000 });
});

test('click sender row opens drawer', async ({ page }) => {
  await page.goto('/universe');
  await page.locator('[data-testid="sender-row"]').first().click();
  await expect(page.locator('[data-testid="drawer"]')).toBeVisible();
  await expect(page.locator('[data-testid="drawer-close"]')).toBeVisible();
});

test('Escape closes drawer', async ({ page }) => {
  await page.goto('/universe');
  await page.locator('[data-testid="sender-row"]').first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-testid="drawer"]')).not.toBeVisible();
});

test('chip shows rate-limit text during 429 backoff', async ({ page }) => {
  // Requires MSW in the Playwright context (MSW in browser mode).
  // Mock: /api/gmail/batch-get returns 429 for first call.
  await page.goto('/universe');
  await expect(page.locator('[data-testid="sync-chip"]')).toContainText('rate limited');
});

test('chip click opens error flyout', async ({ page }) => {
  // Seed an error in Dexie before navigation, or trigger one via mock.
  await page.goto('/universe');
  await page.locator('[data-testid="sync-chip"]').click();
  await expect(page.locator('[data-testid="error-flyout"]')).toBeVisible();
  await expect(page.locator('[data-testid="copy-json-btn"]')).toBeVisible();
});
```

### Sampling Rate

- **Per task commit:** `npm test` (unit + integration, ~3–5s)
- **Per wave merge:** `npm test && npm run test:e2e`
- **Phase gate:** full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `src/lib/sync/backoff.test.ts` — covers SYNC-03 backoff schedule
- [ ] `src/lib/sync/state-machine.test.ts` — covers SYNC-06 transitions + resume
- [ ] `src/lib/sync/incremental-poll.test.ts` — covers SYNC-02 cadence + SYNC-07 fallback
- [ ] `src/lib/db/errors.test.ts` — covers META-04 rolling-100 prune
- [ ] `src/lib/db/messages.test.ts` — covers SYNC-04 idempotent writes
- [ ] `src/lib/server/gmail/batch-client.test.ts` — covers SYNC-03 batch mechanics
- [ ] `src/mocks/handlers.ts` — MSW handler definitions
- [ ] `src/mocks/fixtures/` — fixture message data
- [ ] `tests/e2e/sync.spec.ts` — Playwright E2E
- [ ] `vite.config.ts` — add `happy-dom` for DB tests (or per-file docblocks)
- [ ] `npm install -D happy-dom` — test environment for IndexedDB

---

## Standard Stack

| Library | Version | Purpose | Source |
|---------|---------|---------|--------|
| `dexie` | `^4.0.0` (4.4+ for IDB 3.0 efficiency) | IndexedDB schema, liveQuery, transactions | Locked in CLAUDE.md |
| `@humanspeak/svelte-virtual-list` | `^0.4.6` | Virtualization for main list + drawer | Research recommendation |
| `happy-dom` | latest | Test environment for IndexedDB in Vitest | Test infrastructure |
| `googleapis` | `^171.4.0` (already installed) | `users.messages.list`, `history.list`, auth | Existing dependency |

No new networking libraries needed. Batch endpoint uses native `fetch`. State machine is hand-rolled (no XState — overkill for 4-state machine with a single user).

---

## Common Pitfalls

### Pitfall 1: `liveQuery` returns `undefined` on first render (regression #12341)
**What goes wrong:** `groups.current` is `undefined` before the first Dexie read completes, causing a render crash if the template iterates without null-guard.
**How to avoid:** always guard: `{#each (groups.current ?? []) as g}`. The `fromStore` wrapper initializes `current` as `undefined` until the first observable emission.

### Pitfall 2: Compound index query uses wrong key range syntax
**What goes wrong:** `db.messages.where('[senderDomain+internalDate]').equals([domain, someDate])` — wrong; `between` is needed for a range within one domain.
**How to avoid:** use `db.messages.where('[senderDomain+internalDate]').between([domain, Dexie.minKey], [domain, Dexie.maxKey])`. This is the documented Dexie compound-key range pattern.

### Pitfall 3: Batch endpoint URL uses full URL in sub-requests
**What goes wrong:** `GET https://gmail.googleapis.com/gmail/v1/users/me/messages/...` inside the multipart body → `400 Bad Request` from the batch endpoint.
**How to avoid:** sub-request URL must be path-only: `GET /gmail/v1/users/me/messages/{id}?format=metadata`.

### Pitfall 4: Checkpoint written outside the Dexie transaction
**What goes wrong:** tab closes between `db.messages.bulkPut(batch)` succeeding and `db.syncState.put(checkpoint)` running. On resume, checkpoint is behind actual data; some messages fetched twice.
**How to avoid:** wrap both writes in `db.transaction('rw', db.messages, db.syncState, async () => { ... })`. IndexedDB transaction = atomic.

### Pitfall 5: 250ms inter-batch pause omitted
**What goes wrong:** tight batch loop fires 100 batches/sec, each consuming 50 quota units → `429` within seconds.
**How to avoid:** `await new Promise(r => setTimeout(r, 250))` after each batch success. The `BackoffController.wait()` call handles 429s, but the pause avoids triggering them in the first place.

### Pitfall 6: Svelte store `$`-prefix used in rune-mode script block
**What goes wrong:** `const groups = $senderGroupsStore` in a `<script>` block throws "Can only use $ prefix in template or reactive context."
**How to avoid:** use `fromStore(liveQuery(...))` and access `.current` property. Reserve `$`-prefix for template-level usage.

### Pitfall 7: `relativeDate` is server-only
**What goes wrong:** trying to import `$lib/server/relativeDate` in a client component → SvelteKit build error ("Cannot import server module from client").
**How to avoid:** move `relativeDate.ts` to `$lib/utils/relativeDate.ts` (not under `$lib/server/`). It has no server dependencies — the `$lib/server/` prefix is the restriction. This is a Phase 2 refactor task in Plan 02-01.

### Pitfall 8: `historyId` type confusion (string vs number)
**What goes wrong:** `historyId` from `getProfile()` is a string in the API response. Comparing it or passing it as a number causes subtle bugs.
**How to avoid:** always treat `historyId` as `string` through the entire stack. Store as string in Dexie, pass as string to `history.list`.

---

## Module Boundaries

```
src/
├── lib/
│   ├── db/
│   │   ├── schema.ts         — EmailNodeDB class, table interfaces
│   │   ├── errors.ts         — appendError(), rolling-100 helper
│   │   └── stores.ts         — senderGroups(), domainThreads(), syncStateStore(), recentErrors()
│   ├── sync/
│   │   ├── backoff.ts        — BackoffController, backoff singleton, BackoffExhaustedError
│   │   ├── state-machine.ts  — bootSyncStateMachine(), state transitions
│   │   ├── incremental-poll.ts — scheduleNextPoll(), runIncrementalPoll(), 404 fallback
│   │   └── emit-error.ts     — logBackoff(), logGmailError(), logHistoryFallback()
│   ├── server/
│   │   └── gmail/
│   │       ├── client.ts      — existing; extend only (add getProfile, do not fork)
│   │       ├── threads.ts     — retire listRecentThreadsMetadata; refactor into building block
│   │       └── batch-client.ts — new: gmailBatchGet(ids[], accessToken): MessageRow[]
│   └── components/
│       ├── SyncChip.svelte    — new: chip + flyout trigger
│       ├── ErrorFlyout.svelte — new: error log list + copy-as-JSON
│       ├── SenderList.svelte  — new: replaces ThreadList.svelte (grouped rows + virtual list)
│       ├── SenderRow.svelte   — new: two-line sender group row
│       ├── ThreadDrawer.svelte — new: right-side drawer overlay
│       ├── DrawerRow.svelte   — new: per-thread row in drawer
│       ├── HeaderAccount.svelte — existing; extend header row to include SyncChip slot
│       └── DisconnectModal.svelte — existing; reference pattern for drawer
└── routes/
    └── (app)/
        ├── +layout.svelte     — extend: add <SyncChip> to header row, boot sync on mount
        ├── universe/
        │   ├── +page.server.ts — slim down: return auth context only (no Gmail call)
        │   └── +page.svelte   — rewrite: Dexie-driven SenderList + ThreadDrawer
        └── api/
            ├── sync/
            │   └── start/+server.ts    — new: fetch baseline historyId via getProfile
            ├── gmail/
            │   ├── messages/+server.ts — new: proxy users.messages.list
            │   ├── batch-get/+server.ts — new: proxy /batch/gmail/v1
            │   └── history/+server.ts  — new: proxy users.history.list
            └── errors/+server.ts      — optional: server-side error logging if needed
```

---

## Open Questions

1. **`+page.server.ts` minimal return** — Phase 1's `+page.server.ts` currently calls Gmail and returns rows. Phase 2 should make it return only `{ accountEmail }` (auth context). The `load` function remains to keep the auth guard active. Need to confirm the layout-level auth guard alone is sufficient if `+page.server.ts` returns nothing Gmail-related. This is a planner-resolvable question (check `(app)/+layout.server.ts` — it already handles redirect; `+page.server.ts` can return `{}` safely).

2. **Dexie `between()` with `Dexie.minKey`/`Dexie.maxKey` in TypeScript** — These are typed as `any` in Dexie 4.x. The compound-index between query may require a cast. Planners should verify the exact TypeScript signature in Dexie 4 during Plan 02-01 implementation. Workaround: `between([domain, -Infinity], [domain, Infinity])` (number bounds instead of Dexie sentinels).

3. **MSW in Playwright context** — The E2E tests that mock Gmail 429 responses require MSW running in browser mode during Playwright tests. This requires MSW's service-worker setup (`public/mockServiceWorker.js`) and a test-only route that enables mocking. Confirm approach during Plan 02-02 or 02-03.

4. **`relativeDate` client-side move** — The function is currently at `src/lib/server/relativeDate.ts`. Moving it to `src/lib/utils/relativeDate.ts` is a small breaking change to the import in `+page.server.ts`. This is a Wave 0 cleanup for Plan 02-01; existing server usage updates its import path.

---

## Sources

### Primary (HIGH confidence)
- Dexie.js official docs `dexie.org/docs/liveQuery()` — store contract, liveQuery behavior
- Dexie.js official docs `dexie.org/docs/Tutorial/Svelte` — Svelte integration patterns
- Gmail API official docs `developers.google.com/workspace/gmail/api/guides/batch` — batch endpoint format, limits, Content-ID pattern
- Gmail API reference `developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list` — list parameters, q syntax
- Existing codebase: `src/lib/server/gmail/client.ts`, `src/lib/components/DisconnectModal.svelte`, `src/lib/components/HeaderAccount.svelte` — patterns to reuse
- `.planning/phases/02-persistence-sync/02-CONTEXT.md` — 19 locked decisions
- `CLAUDE.md` — stack constraints, no Worker in Phase 2, server-only token rule

### Secondary (MEDIUM confidence)
- `@humanspeak/svelte-virtual-list` GitHub + npm — Svelte 5 compatibility, API, active maintenance verified via search
- GitHub issue dexie/Dexie.js#2075 — `fromStore()` pattern for runes compatibility
- GitHub issue sveltejs/svelte#12341 (closed) — liveQuery undefined regression, confirmed fixed
- ARCHITECTURE.md §2.A, §2.B, §4 — initial sync flow, state machine design

### Tertiary (LOW confidence — verify during implementation)
- Exact `fromStore()` import path in Svelte 5.55.7 — verify `'svelte/store'` export in current version
- `Dexie.minKey`/`Dexie.maxKey` TypeScript types in Dexie 4.x — verify exact compound-index between() syntax

---

## RESEARCH COMPLETE

**Phase:** 2 - Persistence & Sync
**Confidence:** HIGH (stack locked, patterns verified against official docs and codebase)

### Key Findings

- **Dexie schema is fully specified**: `messages` (thread-keyed with compound index `[senderDomain+internalDate]`), `syncState` (singleton id=1), `errors` (rolling-100 with ts index for pruning). Phase 3 bumps to v2.
- **liveQuery + Svelte 5**: use `fromStore(liveQuery(...))` from `'svelte/store'`. The `$`-prefix works in templates; `fromStore` is needed in rune-mode script blocks. Always guard `value.current ?? []`.
- **Batch endpoint**: raw `fetch` to `/batch/gmail/v1`, multipart/mixed, path-only sub-request URLs, 50 per batch (not 100), Content-ID for response correlation. First batch of 10 messages enables the <5s first render.
- **Polled-fetch over SSE**: the sync loop is browser-driven (CLAUDE.md §8). No server-side streaming needed. liveQuery handles progressive UI updates automatically.
- **Virtualization**: `@humanspeak/svelte-virtual-list` (v0.4.6, Svelte 5 native, March 2026). The official `@sveltejs/svelte-virtual-list` is Svelte 4 only and unmaintained.
- **`relativeDate.ts` must move** from `$lib/server/` to `$lib/utils/` before client components can use it.

### File Created
`.planning/phases/02-persistence-sync/02-RESEARCH.md`

### Confidence Assessment

| Area | Level | Reason |
|------|-------|--------|
| Standard Stack | HIGH | Dexie 4, googleapis, Svelte 5, Vitest — all locked in CLAUDE.md; versions confirmed |
| Schema Design | HIGH | Access patterns derived from locked UX decisions; compound index pattern is documented Dexie |
| Batch Endpoint | HIGH | Official Gmail docs; format confirmed |
| liveQuery + runes | MEDIUM | `fromStore` pattern is community-confirmed; Dexie has no official Svelte 5 docs page yet |
| Virtualization | MEDIUM | @humanspeak confirmed Svelte 5 native; production readiness inferred from maintenance history |
| State Machine | HIGH | Derived directly from ARCHITECTURE.md §4 + CONTEXT.md locked decisions |
| Backoff Design | HIGH | Schedule locked in requirements; implementation pattern is standard |

### Open Questions Remaining
- Exact `fromStore` import path in Svelte 5.55.7 (verify during Plan 02-01 implementation).
- MSW service-worker setup for Playwright E2E mocking (resolve during Plan 02-02/03).
- Whether `+page.server.ts` can safely return `{}` with no Gmail data once layout guard handles auth (resolvable by planner from existing code).

### Ready for Planning
Research complete. Planner can create PLAN.md files for all four plans (02-01, 02-02, 02-03, 02-04).
