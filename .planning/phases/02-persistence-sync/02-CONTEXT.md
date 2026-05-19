# Phase 2: Persistence & Sync - Context

**Gathered:** 2026-05-19
**Status:** Ready for planning

<domain>
## Phase Boundary

Build the data flywheel. By phase end:

- Dexie schema persists `messages` (thread-keyed), `syncState` (historyId + state-machine progress + checkpoint), `errors` (rolling 100-entry buffer), with migration-safe version bumps.
- A wrapping Gmail proxy client honors OAuth refresh (already in `src/lib/server/gmail/client.ts`), batches via `/batch/gmail/v1` (≤100 IDs), and handles 429/5xx with the locked backoff schedule (1s/2s/4s/8s/60s + `Retry-After`).
- Initial sync renders the first sender-grouped row within 5 seconds of consent and completes the 30-day window in <2 minutes for a typical inbox; closing the tab mid-sync and reopening resumes from the last successful checkpoint without re-fetching synced data.
- Incremental polling via `users.history.list` picks up newly-arrived mail within 5 minutes when the tab is focused, 30 minutes when backgrounded; `historyId`-404 falls back to a recent-window re-sync rather than failing.
- `/universe` evolves from Phase 1's flat 50-thread list into a Dexie-driven, sender-grouped, reactive list that streams in as sync progresses; clicking a sender row opens a right-side drawer overlay listing that domain's threads.
- The slim header carries a persistent sync chip exposing state, freshness, rate-limit backoff, and historyId fallback — clickable to a flyout of recent errors.

**Out of scope for this phase** (handled later):
- Embeddings, k-means clustering, Claude cluster naming, on-demand summaries — Phase 3.
- Logo fetching (Brandfetch / favicon / glyph), texture atlases, the Threlte canvas — Phase 4.
- Triage actions (archive/star/read-toggle/delete), search, full-thread-body expansion, in-drawer Summarize button — Phase 5.
- Settings page (META-03), full backfill beyond 30 days (SYNC-01 completion), final perf pass — Phase 6.
- `READ-03` search and `READ-05`/`READ-06` (Open-in-Gmail + full-body fetch) are Phase 5 per ROADMAP; the Open-in-Gmail link in the drawer here is a freebie because the deep-link format is trivial and already in Phase 1's D-14.

</domain>

<decisions>
## Implementation Decisions

### Sync progress UI

- **D-01:** A single persistent sync chip lives in the slim header (extending Phase 1's D-09 `HeaderAccount` row). One chip — not a top bar, not an inline banner. The chip carries every sync state the user needs to see.
- **D-02:** During active sync, the chip shows **exact counts**: `syncing 12,431 / 87,209`. No percent, no human phrase. The owner is a master-programmer persona and wants to see real progress and spot stalls.
- **D-03:** State labels:
  - `idle` → no chip text, just dot (pre-auth shouldn't reach here; `(app)` layout guards already).
  - `fetching_recent` → `syncing recent · {done} / {total}` (total = list-step result count for the 30-day window).
  - `fetching_history` → `catching up · {done} / {total}` after recent finishes. (History scope expands in Phase 6 — chip text adapts.)
  - `live` (steady state) → `✓ up to date · {Nm ago}` where N is "time since last successful poll".
- **D-04:** Backoff and historyId fallback **mutate the chip**, they do not raise toasts. Variants:
  - Mid-backoff: `⚠ rate limited · retrying in 8s` (countdown ticks down).
  - HistoryId-404 recovery: `↻ history expired · re-syncing last 30 days`.
  - When backoff/fallback resolves, chip returns to its previous progress/steady text.
- **D-05:** The chip is **clickable**. Clicking opens an error-log flyout anchored to the chip (see D-16). When an active warning state is showing, the chip takes an amber accent; when no active warning but unresolved errors exist in the log, a tiny count badge sits on the chip (`3`).

### Drawer scope in Phase 2

- **D-06:** `/universe` shows **sender-grouped rows** (group by sender domain). Click a row → right-side drawer overlay opens with that domain's thread list. This satisfies READ-01/READ-02 for Phase 2 and sets the drawer pattern Phase 5 reuses unchanged when the click trigger moves from a row to a 3D node.
- **D-07:** Drawer contents (Phase 2 scope):
  - Thread rows: subject · sender display name · relative date · read state (dim) · star state (icon).
  - One link per row: **"Open in Gmail"** → `https://mail.google.com/mail/u/0/#inbox/<threadId>` (reuses Phase 1 D-14 deep-link format; technically satisfies a slice of READ-05 for free).
  - **No** Summarize button, **no** triage buttons, **no** full-thread-body expansion in this phase. These slots are deliberately absent from the markup (not disabled-with-tooltip) — Phase 3 and Phase 5 fill them via component slots or composition.
  - **No** search input in the drawer (READ-03 is Phase 5).
- **D-08:** Drawer behavior:
  - Right-side overlay, ~400–480px wide, dims the page behind it (backdrop pattern reused from `DisconnectModal.svelte`).
  - Dismissal: Escape key (document-level keydown, same pattern as Phase 1 D-10 modal), backdrop click, explicit `×` close button.
  - One drawer at a time; opening a new sender closes the current one.
- **D-09:** Drawer thread list loads **all** threads for the domain from Dexie via `liveQuery`. **Virtualize** the list (svelte-virtual-list or a focused IntersectionObserver-driven equivalent) so high-volume senders (newsletters, Slack, GitHub notifications) render cheaply. No "load more" button — paging is a UX seam the local cache makes unnecessary.

### List view evolution

- **D-10:** `/universe` row content (two visual lines, mirrors Phase 1 D-13's rhythm):
  ```
  stripe.com · 47 threads                                2h ago
  Your March receipt
  ```
  Line 1: sender domain · thread count · most-recent-activity relative date.
  Line 2: latest thread subject.
  No unread/star aggregates on the row (keeps the visual sparse and preview-of-the-universe friendly; aggregates are visible inside the drawer per D-07).
- **D-11:** Default sort: **most recent activity first** — sender groups ordered by their latest thread date descending. Pairs with the chip's freshness indicator: new mail bubbles a sender to the top visibly. (Volume-based sorting becomes implicit later when Phase 4 scales node *size* by count.)
- **D-12:** The list **streams in as sync progresses**. Dexie `liveQuery` is the source of truth — each completed Gmail batch writes threads, the list reactively grows. Sender groups appear, then their counts climb as more threads land for that domain. Satisfies SYNC-01 ("visible within 5 seconds") and SYNC-05 ("no silent spinners").
- **D-13:** **Virtualize the list from the start.** A noisy 30-day window can produce 500+ unique domains; full backfill in Phase 6 will push that toward thousands. Build the virtualization now; don't bolt on later. Choose a small dependency (e.g. `svelte-virtual-list`) or hand-roll IntersectionObserver — planner picks during research.
- **D-14:** Empty/loading/error states carry forward from Phase 1 D-16:
  - **Pre-auth:** redirect (already handled by `(app)/+layout.server.ts`).
  - **Post-auth pre-first-batch:** skeleton sender-rows + chip showing `syncing recent · 0 / ?`. No silent spinners.
  - **Empty inbox** (rare; fresh account): "No threads in your inbox yet."
  - **Sync error blocking initial render:** plain-language error + Retry button (the chip simultaneously shows the structured error state per D-04).
- **D-15:** `/universe` is the **only** route this phase touches. The fallback `/threads` route mentioned in Phase 1 D-15 lands in Phase 4 when `/universe` becomes the canvas; not needed yet.

### Error log surface (META-04)

- **D-16:** Errors persist to a Dexie `errors` table (rolling 100-entry buffer, oldest evicted on overflow). The header chip is **clickable** → opens a small flyout (anchored to the chip) listing the most recent ~20 entries with timestamps and a **"Copy as JSON"** button. Phase 6's settings page reuses this same flyout component and adds the full export path.
- **D-17:** What gets logged (Phase 2 scope):
  - Every non-2xx Gmail response after retries are exhausted (terminal Gmail HTTP errors).
  - Every backoff event (entering backoff with the resulting delay; **not** each retry attempt within the loop).
  - Every `historyId`-404 fallback event.
  - **Skip:** transient retries that resolved, every successful sync batch, every poll. Keeps the 100-entry buffer signal-rich.
- **D-18:** Error entry schema (Dexie row):
  ```ts
  {
    id: string,            // ULID or `${ts}-${nanoid(6)}`
    ts: number,            // ms epoch
    severity: 'warn' | 'error',
    kind:
      | 'gmail_http'       // terminal non-2xx after retries
      | 'backoff'          // entered backoff, with delayMs
      | 'history_fallback' // historyId-404, falling back to recent-window
      | 'dexie'            // local persistence failure
      | 'sync_internal',   // state-machine guard violation, etc.
    message: string,       // human-readable one-liner
    context: {
      httpStatus?: number,
      retryAfterMs?: number,
      delayMs?: number,
      endpoint?: string,
      batchSize?: number,
      historyId?: string,
      // freeform but typed-narrow per `kind`
    }
  }
  ```
  Structured fields enable Phase 6 to filter/group; `kind` is exhaustive for Phase 2's surfaces — Phase 3+ extend the union as new error sources land.
- **D-19:** Chip warning signal:
  - Default: chip in muted (neutral) accent.
  - **Active warning state** (mid-backoff or in history-fallback): chip takes an **amber** accent for the duration of the condition.
  - **Resolved but log non-empty**: amber accent drops; a tiny count badge (`3`) appears on the chip showing the number of unresolved entries. (A user-initiated "Mark as reviewed" action lives in the Phase 6 settings page — Phase 2's badge stays until that ships.)

### Claude's Discretion

- Exact visual design of the chip (icon set, accent shade, micro-animation on state transitions) provided D-02–D-05 state labels stay faithful.
- The Dexie schema field types and indexes — planner derives from SYNC-04 + the access patterns implied by D-09 (drawer reads by domain) and D-11 (list reads by latest activity).
- The drawer animation (slide-in duration/easing), backdrop opacity, and focus management beyond Escape-to-close.
- Specific virtualization library choice for the list and drawer (or hand-rolled IntersectionObserver) — planner picks during research; budget impact is small.
- Whether the SSE stream from server to browser (architecture §A line 96–98) is a true SSE endpoint or a polled fetch loop driven by the state machine — both are acceptable; pick whichever simplifies resume-after-crash.
- The Dexie migration story for v1 → v2 schema bumps. Schema starts at v1 in this phase; no real migration yet. Establish the pattern so Phase 3 (`embeddings`, `clusters`, `companyNodes` tables) can bump cleanly.
- Internal module boundaries inside `src/lib/sync/` (state machine, batch fetcher, checkpoint writer) and inside `src/lib/db/` (Dexie schema + reactive store wrappers).

### Folded Todos

None — `gsd-tools todo match-phase 2` returned zero matches.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project intent + locked requirements

- `.planning/PROJECT.md` — Vision, constraints, Key Decisions table, git-hygiene rules, current state.
- `.planning/REQUIREMENTS.md` §Sync & Persistence, §Reading, §Privacy & Polish — **SYNC-01 through SYNC-07, READ-01, READ-02, META-04** are the acceptance contract for this phase.
- `.planning/ROADMAP.md` §"Phase 2: Persistence & Sync" — Goal, success criteria (6 items), the four plans this phase splits into (02-01 Dexie schema + reactive store layer, 02-02 Gmail proxy client extensions, 02-03 initial progressive sync, 02-04 incremental sync via `history.list`).
- `CLAUDE.md` §Technology Stack item 3 "Gmail API Client", item 7 "Local Persistence", item 8 "Background Sync" — Stack rules for Gmail batching, Dexie usage, Web Worker vs in-page async loop split.

### Phase 1 carry-forward

- `.planning/phases/01-connect-see/01-CONTEXT.md` — Token storage (D-01..D-04), privacy disclosure (D-05..D-08), connect/disconnect/reconnect flow (D-09..D-12), 50-thread proof list (D-13..D-16), scaffold conventions (D-17..D-19). Phase 2 explicitly evolves the `/universe` view (D-15), reuses the slim header pattern (D-09), and reuses the modal/keydown dismissal pattern (D-10).
- `.planning/phases/01-connect-see/01-VERIFICATION.md` — What Phase 1 actually shipped; useful to confirm assumptions about existing surfaces before planning.

### Architecture context

- `.planning/research/ARCHITECTURE.md` §1 "Components" — Where the sync engine, IndexedDB layer, and reactive store sit; what each owns vs doesn't own.
- `.planning/research/ARCHITECTURE.md` §2.A "Initial sync (cold start)" — End-to-end narrative of the 30-day sync flow the Phase 2 state machine implements (steps 1–3 are the Phase 2 scope; steps 4–9 are Phase 3+).
- `.planning/research/ARCHITECTURE.md` §2.B "Incremental sync" — `history.list` flow, delta application, poll cadence.
- `.planning/research/ARCHITECTURE.md` §4 "Sync Engine Design" — State machine, rate-limit strategy, resume-after-crash semantics (the authoritative summary of how the sync layer behaves).
- `.planning/research/ARCHITECTURE.md` §8 "Deployment Topology" — IndexedDB table inventory (`messages`, `embeddings`, `clusters`, `companyNodes`, `logos`, `syncState`); Phase 2 owns `messages` and `syncState` (and adds `errors` per META-04); later phases add the rest.
- `.planning/research/STACK.md` §3 "Gmail API Client" — `googleapis` 140+ confirmation, `gmail.modify` scope, server-only token rules; section on batch endpoint.
- `.planning/research/STACK.md` §7 "Local Persistence" — `dexie` 4.x choice rationale, anti-patterns to avoid (`localStorage`, WebSQL).
- `.planning/research/STACK.md` §8 "Background Sync" — Web Worker for compute (Phase 3 territory), **in-page async loop** for Gmail API calls (Phase 2 scope), `comlink` for Worker RPC when Phase 3 lands.

### Pitfalls that shape this phase

- `.planning/research/PITFALLS.md` §G-01 "Burst rate limit hit during initial 100k-email sync" — Drives the backoff schedule in SYNC-03 and the batch-endpoint requirement. Build the rate-limit machinery into the Gmail proxy from day one.
- `.planning/research/PITFALLS.md` §G-02 "Refresh token expires silently after 7 days" — Already handled in Phase 1 (`InvalidGrantError` + `/reconnect` route); Phase 2's sync loop must surface `invalid_grant` consistently when long-running.
- `.planning/research/PITFALLS.md` §G-04 "`historyId` mismatch after long offline period" — Drives D-04 (chip recovery state) and SYNC-07 (fallback to recent-window re-sync). Treat the fallback as part of the state machine, not an edge case.
- `.planning/research/PITFALLS.md` §G-05 "Threads vs messages confusion" — Node sizing is by **thread** count, not message count; triage operates on `threadId`. Bake the thread-as-unit decision into the Phase 2 schema (`messages` table is thread-keyed) so Phase 3+ inherit it.
- `.planning/research/PITFALLS.md` §P-01, P-02, P-03 — Cache-encryption / disk-leak surfaces. IndexedDB cache is in-browser only; document the trust posture in the privacy disclosure copy (already done in Phase 1 D-07 — Phase 2 just needs to behave consistently with that copy).

### Existing code Phase 2 must not break

- `src/lib/server/gmail/client.ts` — `gmailClientFor`, `withInvalidGrantRecovery`, `InvalidGrantError`. The Phase 2 batch + backoff wrapper extends *this* module; do not fork a parallel client.
- `src/lib/server/gmail/threads.ts` — `listRecentThreadsMetadata`. The Phase 2 list-then-batch-metadata path supersedes the naive parallel `threads.get` calls here; this function will be retired or refactored into a building block.
- `src/routes/(app)/universe/+page.server.ts` and `+page.svelte` — Phase 1's "load 50 from Gmail at request time" view. Phase 2 replaces the server-side fetch with Dexie-driven client-side rendering; the `error`/`ok` discriminated union pattern still applies.
- `src/lib/components/ThreadList.svelte` — Phase 1's flat row component. Phase 2 likely refactors this into a sender-group row + drawer row pair (or replaces it outright depending on planner's call).
- `src/lib/components/DisconnectModal.svelte` — Reference pattern for backdrop + Escape-dismiss; the new drawer overlay component reuses the keydown/backdrop conventions.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

- **Gmail OAuth-aware client** (`src/lib/server/gmail/client.ts`) — `gmailClientFor(accountEmail)` returns an authenticated `gmail_v1.Gmail` instance with token rotation handled. `withInvalidGrantRecovery` translates revoked grants to `InvalidGrantError` that route handlers redirect to `/reconnect`. Phase 2's batch + backoff wrapper sits on top of this, not beside it.
- **Slim header / `HeaderAccount` component** (`src/lib/components/HeaderAccount.svelte`) — Phase 1 D-09's slim header with `you@gmail.com · Disconnect`. Phase 2's sync chip extends this row; pattern is already isolated.
- **Modal dismissal pattern** (`src/lib/components/DisconnectModal.svelte`) — Document-level keydown for Escape, backdrop click handling, Svelte 5 a11y-compliant. Drawer overlay reuses this pattern.
- **`relativeDate` formatter** (`src/lib/server/relativeDate.ts`) — Already converts a `Date` to "2h ago" / "Mon 14:22" strings. Reusable for sender-row dates and drawer thread dates (move to a shared client-safe location if it's currently server-only).
- **`(app)` route group guard** (`src/routes/(app)/+layout.server.ts`) — Redirects unauthenticated requests to `/`. Phase 2's reactive client-side code can assume `locals.accountEmail` is set in any `(app)` page.

### Established Patterns

- **Server routes own all Google credentials.** The browser never sees access or refresh tokens (Phase 1 D-03, PITFALLS A-01). Phase 2's sync orchestration runs in the browser but every Gmail HTTP request goes through a `+server.ts` route.
- **Discriminated-union page data** (`{ status: 'ok', rows } | { status: 'error', message, rows }`) — Phase 1 D-16's empty/loading/error pattern. Phase 2's reactive store equivalents follow the same shape so the page templates stay similar.
- **Svelte 5 runes** (`$state`, `$derived`, `$effect`, `$props`) for reactivity. Dexie `liveQuery` integrates via a thin runes wrapper (planner research deliverable).
- **TS strict + `verbatimModuleSyntax`** — All new modules type-explicit, no implicit `any`, no untyped imports.
- **`$lib/server/` is the server-only boundary** — Anything under `$lib/server/` cannot be imported into client code. Phase 2's Dexie layer lives under `$lib/db/` or similar; the Gmail proxy stays under `$lib/server/gmail/`.

### Integration Points

- **`/universe` page** — Phase 1 server-renders 50 threads. Phase 2 swaps to client-rendering off Dexie. The `+page.server.ts` becomes minimal (return auth context only) or vanishes; `+page.svelte` becomes a sender-group list + drawer host.
- **Header chip** — Adds a new component (e.g. `<SyncChip>`) into the `(app)/+layout.svelte` header row alongside `<HeaderAccount>`. Phase 6's settings gear later joins the same row.
- **Gmail proxy** — `src/lib/server/gmail/client.ts` is the integration point for backoff + batch. Plan 02-02 adds `gmailBatchGet`, retry/backoff wrapper, and error-stream emission helpers without forking the module.
- **Dexie schema** — New module (e.g. `src/lib/db/schema.ts`) defines `messages`, `syncState`, `errors` tables. Phase 3 extends this file with `embeddings`, `clusters`, `companyNodes`. Phase 4 adds `logos`. Migration discipline (schema versioning) starts here.
- **State machine** — New module (e.g. `src/lib/sync/state-machine.ts`) drives `idle → fetching_recent → fetching_history → live`. Checkpoint persistence per batch goes through the Dexie layer. The state machine is the unit Phase 6's full-backfill drive (06-01) extends.

</code_context>

<specifics>
## Specific Ideas

- **The chip should feel like a status line, not a notification.** Persistent, calm, single-line, never moves. The owner already mentioned (Phase 1 thread) that the app should feel like instruments on a dashboard — the chip is one of the instruments.
- **No toasts in Phase 2.** Backoff and historyId fallback are common enough during a noisy network session that toast cascades would be hostile. The chip is the entire surface for transient sync state.
- **Honest counts over friendly phrases.** `12,431 / 87,209` over `syncing recent mail…`. The owner wants the gears visible — same instinct that produced D-13's bland 50-thread list (showing the wiring, not faking polish).
- **Drawer is a Phase 2 dry-run for the Phase 5 component.** Build the component shape and slots in this phase; Phase 5 fills the action slots (Summarize, triage, full-body expand, search). The click trigger swaps from row → 3D node between Phase 4 and Phase 5 with no rewrite.
- **Open-in-Gmail in the drawer is a free win.** Same deep-link format as Phase 1 D-14. Even though READ-05 formally belongs to Phase 5, including the link now costs ~5 lines and lets the owner actually use the app for triage via Gmail itself if the Phase 2 surface ships before Phase 5.

</specifics>

<deferred>
## Deferred Ideas

- **Manual re-sync trigger** ("force re-sync now" button). Useful for debugging but not in any acceptance criterion. Phase 6's settings page already has "Reset cache and re-sync" (META-03) which covers the nuclear option. A lighter "refresh" button can be added during Phase 6 polish if needed.
- **Initial sync window scope expansion.** SYNC-01 locks "recent 30 days first." Phase 3's clustering needs ≥500 embeddings to fit k=8 well; on a quiet inbox the 30-day window may not hit 500 threads. Decide in Phase 3 whether to widen the initial window or just let clustering wait for backfill to catch up.
- **"Mark errors as reviewed" action.** D-19's badge stays until reviewed; the actual review action lives in Phase 6 settings. Phase 2 just exposes the structured log + flyout.
- **Drawer keyboard navigation** (J/K through threads, Enter to open in Gmail). POLISH-04 (v1.x). Phase 2 ships Escape-to-close only.
- **Account-mismatch on incremental sync** (different account email returns from token refresh). Edge case carried over from Phase 1 deferred; still belongs in Phase 6.
- **SSE vs polled fetch for the server → browser stream.** Architecturally either works; flagged in Claude's Discretion above. If a strong preference emerges during planning research, capture it then.
- **Cache export/import.** Useful for debugging or migrating between machines. Not in v1 scope; revisit if the single-user app outgrows one device.

</deferred>

---

*Phase: 02-persistence-sync*
*Context gathered: 2026-05-19*
