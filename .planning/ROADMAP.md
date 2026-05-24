# Roadmap: Email Node

## Overview

Six phases take Email Node from a fresh SvelteKit scaffold to a working single-user inbox visualization. Each phase delivers a vertical slice the owner can use end-to-end: the auth wire-up proves Gmail integration before any visualization (Phase 1), the cache + sync engine makes the data flywheel turn (Phase 2), AI assigns clusters and summaries (Phase 3), the 3D galaxy renders the metaphor (Phase 4), triage makes the universe actionable (Phase 5), and backfill + settings + a final perf pass close out v1 (Phase 6). Plan-Check + Verifier subagents gate each phase; auto-advance is off so user approval is required at every transition.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Reserved for urgent insertions (none currently)

- [x] **Phase 1: Connect & See** — OAuth + scaffold + minimum proof the Gmail wiring works (completed 2026-05-24)
- [ ] **Phase 2: Persistence & Sync** — Dexie cache + progressive 30-day sync + incremental polling + resume-after-crash
- [ ] **Phase 3: Brains** — Voyage embeddings + k-means clustering + Claude cluster naming + on-demand summaries
- [ ] **Phase 4: The Universe** — Threlte 3D galaxy scene + logos + camera flights + camera-preserving relayout
- [ ] **Phase 5: Triage** — Drawer + 4 triage actions + search + open-in-Gmail
- [ ] **Phase 6: Backfill & Polish** — Full-history backfill + settings page + final perf pass

## Phase Details

### Phase 1: Connect & See

**Goal**: Owner can run the dev server, click "Connect Gmail," complete the OAuth2 flow, see the privacy disclosure, and see the 50 most-recent threads as a plain list — proving the auth + Gmail wiring is correct before any visualization is built.

**Depends on**: Nothing (first phase)

**Requirements**: AUTH-01, AUTH-02, AUTH-03, META-01, META-05

**Success Criteria** (what must be TRUE):
  1. User can click "Connect Gmail" and complete the OAuth2 PKCE flow end-to-end (consent screen → callback → token stored → redirect to /universe).
  2. App displays the 50 most-recent threads as a basic list with subject + sender + date, populated from a real Gmail API call.
  3. When the access token expires, the app refreshes it transparently without breaking the page.
  4. Privacy disclosure appears on first run with an explicit acceptance checkbox before any Gmail call is made.
  5. "Disconnect Gmail" button revokes the OAuth token at Google, clears local state, and returns to the connect screen.
  6. Production deploy uses a separate OAuth client from dev; env-hostname mismatch causes a hard fail at boot.

**Plans**: 3 plans

Plans:
- [x] 01-01: SvelteKit scaffold — adapter-node, Svelte 5 (runes), TypeScript strict, ESLint flat config, Prettier, Husky + lint-staged, baseline routing.
- [x] 01-02: OAuth2 server routes — `/auth/start` (build authorize URL with PKCE), `/auth/callback` (exchange code), encrypted refresh-token storage, dev/prod OAuth client split, env assertions.
- [x] 01-03: First-run UX — privacy disclosure with checkbox, "Connect Gmail" landing page, disconnect button in header, minimal "Recent 50 threads" list page calling `users.threads.list` via server proxy to prove end-to-end wiring.

### Phase 2: Persistence & Sync

**Goal**: Build the data flywheel — IndexedDB cache with Dexie, progressive 30-day sync with honest progress UI, incremental polling, exponential backoff, and resume-after-crash. By end of phase, closing the tab mid-sync and reopening resumes from the last checkpoint.

**Depends on**: Phase 1

**Requirements**: SYNC-01, SYNC-02, SYNC-03, SYNC-04, SYNC-05, SYNC-06, SYNC-07, READ-01, READ-02, META-04

**Success Criteria** (what must be TRUE):
  1. Initial sync renders the first thread within 5 seconds of consent; completes the 30-day window in under 2 minutes for a typical inbox.
  2. Closing the tab mid-sync and reopening resumes from the last successful checkpoint without re-fetching synced data.
  3. Incremental poll picks up newly-arrived mail within 5 minutes when the tab is focused.
  4. Gmail 429 responses trigger exponential backoff (1s/2s/4s/8s/60s, honoring `Retry-After`) with a visible "Rate limited — backing off Ns" UI; no tight retry loops.
  5. Dexie schema persists messages (thread-keyed), syncState (historyId), and error log; schema version bumps are migration-safe.
  6. On `historyId` invalidation (404 from `history.list` after extended offline), app falls back to a recent-window re-sync instead of failing.

**Plans**: 4 plans

Plans:
- [x] 02-01: Dexie schema + reactive store layer — `messages`, `syncState`, `errors` tables with indexes; Svelte 5 runes wrapping `liveQuery` for the UI.
- [x] 02-02: Gmail proxy client — wrapping fetch with OAuth refresh, `/batch/gmail/v1` support, exponential backoff, retry-after honor, error log emission.
- [x] 02-03: Initial 30-day progressive sync — state machine (idle → fetching_recent → fetching_history → live), browser-driven batch loop with atomic Dexie checkpoint per batch, /universe rewrite (Dexie-driven SenderList + ThreadDrawer + SyncChip + ErrorFlyout), resume-after-crash.
- [ ] 02-04: Incremental sync via `history.list` — historyId tracking, poll cadence (5min focused / 30min backgrounded), historyId-404 fallback to recent-window re-sync.

### Phase 3: Brains

**Goal**: The inbox understands itself — Voyage embeddings stored compressed, k-means clusters with frozen centroids for stability, Claude-generated cluster names, on-demand thread summaries. Cost discipline enforced (spend cap, prompt caching, embeddings-not-Claude for hot path). At phase end: the list view from Phase 2 now groups threads into named clusters ("Stripe is mostly Finance").

**Depends on**: Phase 2

**Requirements**: AI-01, AI-02, AI-03, AI-04, AI-05, AI-06, AI-07, READ-04, META-02

**Success Criteria** (what must be TRUE):
  1. Every synced email has an embedding stored in int8 form in Dexie; total storage <60MB for 100k emails.
  2. Eight named topic clusters appear (e.g., "Finance," "Work," "Newsletters") within 30 seconds of initial 30-day sync completing.
  3. Cluster centroids are stable across reloads — reopening the app does not re-shuffle which cluster a given email belongs to.
  4. Clicking "Summarize" on a thread in the list returns a Claude summary within 5 seconds; summary persists in cache.
  5. AI toggle (off) gracefully falls back to domain-only grouping — galaxy still functions, just as one large uncategorized cluster of company nodes. Zero email content sent to Anthropic in this mode.
  6. Anthropic spend cap (configured server-side, default $5/day) blocks Claude calls when exceeded with a clear "Daily AI budget reached" UI state.

**Plans**: 4 plans

Plans:
- [ ] 03-01: Web Worker pipeline — comlink RPC, Voyage embed proxy route, batch embed in chunks of 32, int8 quantization, write to Dexie.embeddings.
- [ ] 03-02: Company-node aggregation + cluster fit — group by `senderDomain` into `companyNodes`, k-means with handpicked seed centroids on first run, freeze centroids on subsequent runs, incremental assignment for new mail.
- [ ] 03-03: Claude cluster naming + on-demand summaries — server proxy routes for `messages.create` (Sonnet 4.6), prompt caching, spend cap enforcement, per-thread summary cache keyed by threadId.
- [ ] 03-04: AI toggle + domain-only fallback mode — settings store, render-time guard that swaps clustering pipeline for raw domain grouping when AI is disabled.

### Phase 4: The Universe

**Goal**: The 3D metaphor renders. Threlte scene with one InstancedMesh per galaxy, logo'd nodes from Brandfetch+favicon+glyph fallback chain, polar layout, volume-scaled nodes, smooth camera flights, BVH picking, and camera-preserving relayout. By phase end: open the app, see the galaxy, orbit it, click a node and see it highlight.

**Depends on**: Phase 3

**Requirements**: SCENE-01, SCENE-02, SCENE-03, SCENE-04, SCENE-05, SCENE-06, SCENE-07, SCENE-08, SCENE-09, SCENE-10

**Success Criteria** (what must be TRUE):
  1. Scene renders ≥30 fps with 1,000 visible nodes on an M-class laptop (measured via Performance API in a smoke test).
  2. Every company node displays a logo — Brandfetch where available, favicon fallback, letter-glyph fallback as a final resort (never blank).
  3. First meaningful galaxy render ≤5 seconds after auth on a cold start.
  4. Clicking a galaxy smoothly tweens the camera to frame it (eased cubic-bezier, no snap cuts).
  5. Node positions are deterministic — closing and reopening the app shows the galaxy in the same layout.
  6. When new mail arrives during user interaction, nodes animate to updated positions without moving the camera.

**Plans**: 5 plans

Plans:
- [ ] 04-01: Threlte scene scaffold — `<Canvas>`, perspective camera, ambient + point lights, browser-only render guard (`ssr = false`), HMR-safe singleton handling.
- [ ] 04-02: InstancedMesh per galaxy + polar layout + volume scaling — one InstancedMesh per cluster, per-instance matrix from polar(domain-hash, distance-from-centroid), scale via `cbrt(emailCount)`.
- [ ] 04-03: Logo pipeline — server-side `/api/logos/:domain` (Brandfetch → favicon proxy → glyph canvas), blob cache in Dexie, per-galaxy texture atlas generation, per-instance UV offset.
- [ ] 04-04: Smooth camera flights + BVH picking — OrbitControls with bounds, click-to-focus-on-galaxy tween, `three-mesh-bvh` accelerated raycaster against InstancedMesh.
- [ ] 04-05: Camera-preserving relayout — animate instance matrices to new positions when clusters shift, defer relayout while user is actively interacting (last input <30s).

### Phase 5: Triage

**Goal**: Make the universe actionable. Click a node → drawer opens with that node's threads + Summarize buttons. All four triage actions (archive, star, read-toggle, delete-with-confirm) work optimistically. Search works (result pane + galaxy highlight). Open-in-Gmail links every thread.

**Depends on**: Phase 4

**Requirements**: READ-03, READ-05, READ-06, TRIAGE-01, TRIAGE-02, TRIAGE-03, TRIAGE-04, TRIAGE-05

**Success Criteria** (what must be TRUE):
  1. Clicking a company node opens the drawer overlay (HTML over canvas) within 200ms; drawer lists threads most-recent-first with subject, snippet, date, read/star state.
  2. All four triage actions (archive, star, mark read/unread, delete-to-trash) work with optimistic UI <50ms and confirmed Gmail round-trip <2s; failure shows a toast and reverts the optimistic change.
  3. Triage actions never move the camera or trigger a galaxy-wide relayout; only the affected node animates (shrink/dim).
  4. Delete-to-trash requires a confirmation dialog that notes Gmail's 30-day retention.
  5. Typing in the search input populates a result pane within the drawer AND visually highlights matching nodes in the galaxy.
  6. Every thread has a working "Open in Gmail" deep link to `mail.google.com`.

**Plans**: 3 plans

Plans:
- [ ] 05-01: Drawer overlay UI — `<HTML>` overlay component with thread list, expand-thread-for-full-body action (READ-06), Summarize button wired to Phase 3's AI-05.
- [ ] 05-02: Triage actions — `users.threads.modify` server proxy, optimistic Dexie update, error toast + revert, per-action visual feedback on nodes (TRIAGE-01..05).
- [ ] 05-03: Search + open-in-Gmail — Gmail `q=` integration, result pane in drawer, galaxy-highlight matching nodes, open-in-Gmail deep links on every thread row.

### Phase 6: Backfill & Polish

**Goal**: Land the plane. Drive SYNC-01 to completion (full inbox history hydrated), build the settings page, validate performance at full scale, lock the production deploy. v1 is officially done at phase end.

**Depends on**: Phase 5

**Requirements**: META-03 (+ integration verification across all prior REQs at full-backfill scale)

**Success Criteria** (what must be TRUE):
  1. Full inbox history (all years) hydrated into Dexie without re-clustering shuffles or quota exhaustion.
  2. Settings page exposes: Disconnect Gmail (AUTH-03), Reset Cache & Re-sync, AI on/off toggle (META-02), Spend dashboard (month-to-date Anthropic cost), Export Error Log (META-04).
  3. Performance metrics meet PROJECT.md constraints at full scale: ≥30 fps with 1,000+ visible nodes, ≤5s cold start, ≥30 fps maintained during background sync.
  4. Production deploy passes all META-05 env-assertion checks; OAuth callbacks succeed in production environment.
  5. The owner can use the app daily for a week without hitting any "this is broken" moments — declared by the owner.

**Plans**: 3 plans

Plans:
- [ ] 06-01: Full historical backfill drive — extend Phase 2's sync engine to fetch beyond 30 days, recluster-checkpoint logic from AI-07 in background, no camera disruption during backfill.
- [ ] 06-02: Settings page — disconnect, reset cache + re-sync, AI toggle, spend dashboard, error log export. Single page, accessible from header gear icon.
- [ ] 06-03: Final perf validation + production deploy — perf smoke test at 1000+ nodes after full backfill, deploy to production hosting, verify env assertions, end-to-end smoke against real Gmail account.

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6.

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Connect & See | 3/3 | Complete   | 2026-05-24 |
| 2. Persistence & Sync | 3/4 | In Progress|  |
| 3. Brains | 0/4 | Not started | - |
| 4. The Universe | 0/5 | Not started | - |
| 5. Triage | 0/3 | Not started | - |
| 6. Backfill & Polish | 0/3 | Not started | - |

**Totals:** 6 phases, 22 plans, 43 requirements covered.
