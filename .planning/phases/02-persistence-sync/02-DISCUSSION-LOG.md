# Phase 2: Persistence & Sync - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-05-19
**Phase:** 02-persistence-sync
**Areas discussed:** Sync progress UI, Drawer scope in Phase 2, List view evolution, Error log surface (META-04)

---

## Sync progress UI

### Q1: Where should the primary sync progress indicator live?

| Option | Description | Selected |
|--------|-------------|----------|
| Slim header chip | Extend Phase 1 D-09 header with a chip: '○ syncing recent…' → '○ syncing history…' → '✓ up to date'. Always visible, never blocks content, easy to make clickable for an error flyout. | ✓ |
| Top progress bar | Thin 1–2px bar under header filling as recent batch lands; separate background-history indication. Stronger signal, more chrome. | |
| Inline banner on /universe | Banner above the thread list, disappears when sync settles. Couples with list states, lower priority than header. | |
| Combined: chip + inline phase banner | Chip for persistent state + temporary inline messages for important transitions. More moving parts. | |

**User's choice:** Slim header chip (Recommended)
**Notes:** Drives D-01 — the chip is the single surface for sync state. Reuses the slim header pattern already established in Phase 1.

---

### Q2: How detailed should the chip's progress text be during initial sync?

| Option | Description | Selected |
|--------|-------------|----------|
| Exact counts | 'syncing 12,431 / 87,209' — honest, debuggable, matches SYNC-05 wording. Spots stalls. | ✓ |
| Percent only | 'syncing 14%'. Cleaner, hides scale and stalls. | |
| Human phrases | 'syncing recent mail…' → 'catching up on older mail…'. Friendliest, least informative. | |

**User's choice:** Exact counts (Recommended)
**Notes:** Aligns with the master-programmer persona — gears should be visible. Drives D-02.

---

### Q3: How should rate-limit backoff and historyId-invalidation surface?

| Option | Description | Selected |
|--------|-------------|----------|
| Chip state changes | Chip mutates: '⚠ rate limited — retrying in 8s' / '↻ historyId expired — re-syncing'. Clickable to open the error log. One stable location. | ✓ |
| Toasts | Transient toast notifications per event. Noisy when backoff bounces. | |
| Chip + persistent inline banner | Chip + inline banner on /universe during the condition. Higher signal but heavy. | |

**User's choice:** Chip state changes (Recommended)
**Notes:** No toasts in Phase 2 — drives D-04 and the "Specific Ideas" note about avoiding notification cascades during noisy network sessions.

---

### Q4: What does the chip show during steady-state (live polling) and after sync completes?

| Option | Description | Selected |
|--------|-------------|----------|
| '✓ up to date · 2m ago' | Persistent quiet chip showing freshness, updated each successful poll. Owner always knows freshness. | ✓ |
| Hide when idle | Chip disappears in steady state, reappears only during activity. Less chrome, ambiguous about app liveness. | |
| Pulsing dot only | Quiet ● pulsing each poll. Cute but ambiguous. | |

**User's choice:** '✓ up to date · 2m ago' (Recommended)
**Notes:** Drives the steady-state branch of D-03.

---

## Drawer scope in Phase 2

### Q1: What's the Phase 2 surface for READ-01 ('open threads for a company node') given the galaxy is Phase 4?

| Option | Description | Selected |
|--------|-------------|----------|
| Sender-grouped list rows + side drawer | `/universe` rows grouped by domain. Click row → right-side drawer with thread list. Phase 5 swaps trigger from row to node without rebuild. | ✓ |
| Inline expansion (no drawer yet) | Accordion-style expansion on row click. Phase 5 throws this away. | |
| Flat list + per-domain page (`/threads/[domain]`) | Cheapest. No UX dry-run of the drawer pattern. | |
| Defer drawer entirely to Phase 5 | Phase 2 only ships the persistent flat reactive list + sync engine. Breaks REQ→phase mapping. | |

**User's choice:** Sender-grouped list rows + side drawer (Recommended)
**Notes:** Resolves the central Phase 2 tension — READ-01/READ-02 land here with a real drawer overlay; Phase 5 inherits the component. Drives D-06.

---

### Q2: What's *in* the Phase 2 drawer? (Triage, summaries, full bodies, search are all Phase 5.)

| Option | Description | Selected |
|--------|-------------|----------|
| Thread rows + Open-in-Gmail only | Subject · sender · date · read/star icons · Open-in-Gmail link. No Summarize, no triage, no body expand. | ✓ |
| Rows + placeholder Summarize/Triage (disabled) | Show eventual buttons disabled with tooltips. Sets expectations but adds dead chrome. | |
| Rows + action slots filled later | Component supports optional action slots; Phase 2 passes none. Less clutter, more structure to set up. | |

**User's choice:** Thread rows + Open-in-Gmail only (Recommended)
**Notes:** Drives D-07. Open-in-Gmail link is a free win — same deep-link format as Phase 1 D-14.

---

### Q3: How does the drawer overlay behave — dismissal and layout?

| Option | Description | Selected |
|--------|-------------|----------|
| Right-side overlay, ~400–480px, Esc / backdrop / × | Classic side-drawer with backdrop dim. Reuses DisconnectModal.svelte patterns. Phase 4/5 reuse the same component over Threlte canvas. | ✓ |
| Right-side panel, no backdrop, content shifts left | List interactive next to panel. Doesn't translate to Phase 4's 3D backdrop. Throwaway. | |
| Bottom sheet | Mobile-first feel. PROJECT scope is desktop only. | |
| Full-page drawer route (`/universe/[domain]`) | Deep-linkable, back-button works. Heavier, doesn't survive Phase 4. | |

**User's choice:** Right-side overlay, ~400–480px wide, dismiss on Esc / backdrop / × (Recommended)
**Notes:** Drives D-08. Reuses existing modal dismissal pattern.

---

### Q4: How many threads does the drawer load on open, and when does it load more?

| Option | Description | Selected |
|--------|-------------|----------|
| Load all from Dexie, virtualize | liveQuery returns all threads for domain; virtualize the list for cheap render. No paging seam — local cache makes it unnecessary. | ✓ |
| Initial 50, 'Load more' button | Less code, no virtualization, UX seam for high-volume senders. | |
| Initial 50, infinite scroll inside drawer | Smoother than button; nested scrolling is finicky. | |

**User's choice:** Load all from Dexie, virtualize list (Recommended)
**Notes:** Drives D-09 — matches the "browser owns the cache" architecture philosophy.

---

## List view evolution

### Q1: What does each sender-grouped row show on /universe?

| Option | Description | Selected |
|--------|-------------|----------|
| Domain · thread count · latest subject · relative date | Two visual lines, mirrors Phase 1 D-13. 'stripe.com · 47 threads · 2h ago' + subject line. Scannable, preview-of-the-universe. | ✓ |
| Domain · count + unread/star aggregates | More dashboard-y. Useful but kills the preview feel. | |
| Domain only, minimal | Closest to galaxy node aesthetic. Too sparse without clicking. | |

**User's choice:** Domain · thread count · latest subject · relative date (Recommended)
**Notes:** Drives D-10 — keeps the row visual rhythm consistent with Phase 1's proof list.

---

### Q2: What's the default sort order for sender groups?

| Option | Description | Selected |
|--------|-------------|----------|
| Most recent activity first | Latest thread date → top. Pairs with chip freshness indicator. | ✓ |
| By thread count (biggest senders first) | Closer to galaxy volume scaling, but buries actionable mail under noise. | |
| Alphabetical by domain | Stable, predictable. Loses recency signal. | |

**User's choice:** Most recent activity first (Recommended)
**Notes:** Drives D-11. Volume signaling deferred to Phase 4's node-size scaling.

---

### Q3: How should the list behave during the initial 30-day sync, before all rows have landed?

| Option | Description | Selected |
|--------|-------------|----------|
| Stream rows in as they arrive | Dexie liveQuery: each batch writes, list reactively grows. Matches SYNC-01 and SYNC-05. | ✓ |
| Show skeleton until 30-day window completes | Cleaner visually, contradicts SYNC-01. | |
| Stream + 'syncing' shimmer overlay on partial rows | Honest about partial state but visually heavy. | |

**User's choice:** Stream rows in as they arrive (Recommended)
**Notes:** Drives D-12.

---

### Q4: Does the list need virtualization in Phase 2, and where does it cap?

| Option | Description | Selected |
|--------|-------------|----------|
| Virtualize from the start; no row cap | 500+ unique domains in 30 days; Phase 6 backfill pushes to thousands. Build it once now. | ✓ |
| Render all rows (no virtualization) | Simpler; degrades badly after Phase 6 backfill. | |
| Render top N, 'show more' button | Adds UX seam, virtualization problem deferred. | |

**User's choice:** Virtualize from the start; no row cap (Recommended)
**Notes:** Drives D-13.

---

## Error log surface (META-04)

### Q1: How visible is the META-04 error log in Phase 2, before the Phase 6 settings page exists?

| Option | Description | Selected |
|--------|-------------|----------|
| Silent in Dexie + clickable chip flyout | Errors persist to `errors` table. Chip click opens flyout with recent entries + 'Copy as JSON'. Phase 6 inherits the flyout. | ✓ |
| Silent in Dexie only | No UI until Phase 6. Stalled sync gives owner no debug surface for an entire phase. | |
| Dedicated `/errors` route | Full table view, export. Heavier; duplicates Phase 6 work. | |
| Silent in Dexie + console.warn for dev | Dev visibility only. Honest about Phase 2 being plumbing. | |

**User's choice:** Silent in Dexie + clickable chip flyout (Recommended)
**Notes:** Drives D-16 — flyout is component groundwork for Phase 6 settings.

---

### Q2: What counts as an error worth logging? Buffer size is locked at 100 in META-04.

| Option | Description | Selected |
|--------|-------------|----------|
| Gmail errors + backoff events + historyId fallback | Terminal non-2xx Gmail responses, each backoff entry with delay, every historyId-404. Skip transient retries. | ✓ |
| Everything | Every retry, every batch, every poll. Buffer burns through in minutes. | |
| Only terminal errors | Cheapest, loses backoff/historyId-fallback breadcrumbs. | |

**User's choice:** Gmail errors + backoff events + historyId fallback (Recommended)
**Notes:** Drives D-17.

---

### Q3: What's the schema shape for each log entry?

| Option | Description | Selected |
|--------|-------------|----------|
| Structured (id, ts, severity, kind, message, context) | Enables Phase 6 filter/group; cheap now; export drops into a debugger. | ✓ |
| Free-form message string | Easiest. Regex-parse later. Almost guaranteed regret. | |
| Structured + raw error object stringified | Max debuggability. More storage; inboxes don't hit Dexie quota. | |

**User's choice:** Structured (Recommended)
**Notes:** Drives D-18 — schema with discriminated `kind` union.

---

### Q4: How does the chip signal that there *are* errors worth looking at?

| Option | Description | Selected |
|--------|-------------|----------|
| Chip color changes for active conditions | Amber during backoff/fallback; tiny count badge when log non-empty post-recovery. | ✓ |
| Always show error count badge if log non-empty | Persistent badge, creates a nag for stale events. | |
| No badge — discoverable only by clicking chip | Cleanest, requires owner to remember. | |

**User's choice:** Chip color changes when active error condition exists (Recommended)
**Notes:** Drives D-19 — "Mark as reviewed" deferred to Phase 6.

---

## Claude's Discretion

- Visual design of the chip (icon set, accent shade, micro-animation) provided D-02–D-05 state labels stay faithful.
- Dexie schema field types + indexes derived from SYNC-04 and the D-09/D-11 access patterns.
- Drawer animation (slide duration/easing), backdrop opacity, focus management beyond Escape-to-close.
- Virtualization library choice (or hand-rolled IntersectionObserver) for list and drawer.
- SSE vs polled fetch for the server → browser sync stream.
- Dexie migration story for v1 → v2 schema bumps (pattern established this phase).
- Internal module boundaries inside `src/lib/sync/` and `src/lib/db/`.

## Deferred Ideas

- Manual re-sync trigger button — Phase 6 settings already has "Reset cache and re-sync".
- Initial sync window expansion (30d vs ≥500 threads) — defer to Phase 3 clustering decision.
- "Mark errors as reviewed" action — Phase 6 settings.
- Drawer keyboard navigation (J/K/Enter) — POLISH-04 / v1.x.
- Account-mismatch detection on incremental sync — Phase 6 (carried from Phase 1).
- SSE vs polled fetch architectural choice — planner's call during research.
- Cache export/import for cross-device debugging — out of v1 scope.
