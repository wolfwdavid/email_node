# Email Node — Handoff for the Next Claude

You are picking up an in-flight project. This file is the briefing.

## Quick facts

- **What it is:** Single-user web app that renders the owner's Gmail inbox as a 3D galaxy. Senders = nodes, clustered into topic "galaxies" (Work, Finance, Newsletters, Personal). SvelteKit + Threlte + TypeScript on the frontend, Gmail REST API + Claude API on the backend.
- **Owner:** mkarurosun@gmail.com (single-user app — no auth/multi-tenancy/billing).
- **Workflow:** This project uses **GSD** (`/gsd:*` commands). All implementation work routes through GSD plans. Don't make freehand edits — start with `/gsd:execute-phase`, `/gsd:quick`, or `/gsd:debug`.
- **Repo:** https://github.com/wolfwdavid/email_node
- **Main branch in repo:** `master` (only branch — no `main` yet).

## Where we are right now

**Milestone v1.0 — 2 of 6 phases complete.**

| Phase                 | Status                  | What it delivered                                                                                                                                                                      |
| --------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Connect & See      | ✓ Complete              | OAuth2 PKCE flow, encrypted refresh-token storage, dev/prod OAuth client split, privacy disclosure, 50-thread proof list                                                               |
| 2. Persistence & Sync | ✓ Complete (2026-05-24) | Dexie cache, progressive 30-day sync, incremental history polling, exponential backoff, resume-after-crash, SyncChip + ErrorFlyout UI, sender-grouped Universe page with thread drawer |
| **3. Brains**         | **▶ Next**              | Voyage embeddings → int8 quantization → k-means clustering → Claude cluster naming + on-demand summaries                                                                               |
| 4. The Universe       | Pending                 | Threlte 3D scene (InstancedMesh per galaxy, logos, BVH picking, camera flights)                                                                                                        |
| 5. Triage             | Pending                 | Drawer triage actions, search, open-in-Gmail                                                                                                                                           |
| 6. Backfill & Polish  | Pending                 | Full-history backfill, settings page, prod deploy                                                                                                                                      |

## Your first commands

```bash
# 1. Read the project rules (binding constraints — including "no AI/Claude mentions in commit messages")
cat CLAUDE.md

# 2. Read the roadmap and the current state
cat .planning/ROADMAP.md
cat .planning/STATE.md

# 3. Skim what Phase 2 just delivered (the foundation you'll build on)
cat .planning/phases/02-persistence-sync/02-VERIFICATION.md
cat .planning/phases/02-persistence-sync/02-04-SUMMARY.md

# 4. Start Phase 3 with the discussion step (gathers context before planning)
/gsd:discuss-phase 3
```

After `discuss-phase` completes, the workflow will route you to `/gsd:plan-phase 3` then `/gsd:execute-phase 3`. Approve at each transition.

## Before kicking off Phase 3 — environment setup the owner must do

Phase 3 introduces two new external dependencies. **Verify these are in place before `execute-phase` — the executor will hit a wall otherwise.**

1. **Voyage AI API key** — sign up at https://www.voyageai.com, then add to `.env.local`:

   ```
   VOYAGE_API_KEY=...
   ```

   Also add the variable name (without value) to `.env.example`.

2. **Anthropic spend cap** — set a hard daily cap in https://console.anthropic.com (CLAUDE.md mandates this; default is $5/day per the roadmap). Phase 3 starts calling Claude in earnest (cluster naming + on-demand summaries).

3. **Confirm existing `.env.local`** still has the Phase 1 vars working:
   ```
   ANTHROPIC_API_KEY
   GOOGLE_OAUTH_CLIENT_ID
   GOOGLE_OAUTH_CLIENT_SECRET
   BRANDFETCH_API_KEY   # not used until Phase 4 but get it now
   OAUTH_REDIRECT_URI
   ```

## Hard constraints — read these or you'll have to revert work

From `CLAUDE.md`:

- **Commit messages NEVER mention Claude, AI, Gemini, or co-authorship.** This is non-negotiable — the repo is the durable artifact. The GSD `commit` helper enforces this.
- **Atomic commits per task** (TDD-style: `test(...)` commit → `feat(...)` commit).
- **Conventional commit prefixes:** `feat`, `fix`, `test`, `docs`, `refactor`, `chore`.
- **No Threlte changes without using InstancedMesh** for repeating geometry — per-mesh draw calls will kill the 30fps target.
- **Claude API calls are server-only.** Never invoke `@anthropic-ai/sdk` from `+page.svelte` or browser code.
- **`gmail.modify` scope only.** Don't widen to `mail.google.com` (triggers stricter Google verification).
- **Use embeddings, not Claude, for cluster assignment.** Claude is the fallback when embedding distance is ambiguous — not the default classifier.

## Project-specific quirks worth knowing

- **Dexie boundary:** anything under `src/lib/server/` is Dexie-free. The server returns events (`{ results, events }`); the browser translates events to Dexie rows. Don't import `$lib/db` from server code — SvelteKit's server-import guard will reject the build.
- **Atomic checkpoint invariant (SYNC-06):** every `db.syncState.put(...)` in a per-batch loop must be inside `db.transaction('rw', db.messages, db.syncState, ...)` alongside the row write. A checkpoint ahead of the data is exactly what the resume-after-crash spec forbids.
- **Server-side auth:** all proxy routes pull `event.locals.accountEmail` from the cookie session set in `(app)/+layout.server.ts`. The browser never passes the email — `bootSyncStateMachine()` takes zero arguments.
- **Test environments:**
  - Default: `node` (server tests, pure logic)
  - Per-file opt-in `// @vitest-environment happy-dom` for Dexie tests (needs `fake-indexeddb/auto` import too)
  - MSW for HTTP mocking — handlers live in `src/mocks/handlers.ts`
- **Two parallel commit streams happened in Phase 2.** Don't be surprised if `git log` shows commits from `David White Wolf` interleaved closely — that's the GSD parallel executor pattern, all real work.

## Phase 3 starting points (read order)

When you start Phase 3 planning, the key research reading is:

1. `CLAUDE.md` § 5 (Anthropic Claude API) and § 6 (Embeddings) — model choices and quantization plan are pre-decided
2. `.planning/ROADMAP.md` § Phase 3 — success criteria and requirements (AI-01..07, READ-04, META-02)
3. `.planning/REQUIREMENTS.md` — the AI-\* and META-02 entries with full acceptance criteria
4. The **Open Questions** at the bottom of `CLAUDE.md` — clustering algorithm (HDBSCAN vs k-means with semantic seeds vs Claude-assisted) is deferred to this phase

## Optional: live-Gmail validation of Phase 2

Phase 2 verifier passed all 10 must-haves in code but flagged 3 items that need a real Gmail account to confirm. These are **not blocking** Phase 3 — only do them if the owner wants confidence before building further:

1. **Live OAuth → first sender row within 5s** of consent
2. **Poll cadence flip** — keep tab focused 5min (chip should refresh to "up to date · just now"), then background 30min (no poll fires), then refocus (poll resumes immediately)
3. **historyId-404 fallback** — manually expire `historyId` in DevTools → IndexedDB → expect chip to flip to `↻ history expired · re-syncing last 30 days`, then recover

Run `/gsd:verify-work 2` to walk through these conversationally.

## Where to look when you're stuck

- **Workflow questions** ("how do I do X with GSD?") → `/gsd:help`
- **Project context** ("why was Y decided?") → `.planning/PROJECT.md` "Key Decisions" + `.planning/STATE.md` "Decisions"
- **What this phase ships** → `.planning/phases/{phase}-{slug}/{phase}-CONTEXT.md`
- **Phase 2 implementation patterns** → `02-*-SUMMARY.md` files have full decision logs
- **Stack reasoning** → `CLAUDE.md` is the source of truth, not Stack Overflow

## What to do first

```bash
/gsd:progress
```

Then if everything looks right and the env vars are in place:

```bash
/gsd:discuss-phase 3
```

Don't skip `discuss-phase`. The clustering algorithm choice (HDBSCAN vs k-means with semantic seeds vs Claude-assisted) is the open question Phase 3 has to close before planning, and `discuss-phase` is where that conversation happens with the owner.

Good luck. — previous Claude
