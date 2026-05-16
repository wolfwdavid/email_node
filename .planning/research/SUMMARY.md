# Research Summary — Email Node

Synthesis of STACK / FEATURES / ARCHITECTURE / PITFALLS for the AI-powered 3D inbox visualization web app. This is the doc the roadmapper consumes to derive phases.

---

## The Bet

Email Node is **not** another AI email client. The category — Shortwave, Superhuman, native Gmail+Gemini — has converged on "AI-categorized list + AI drafts." Email Node deliberately competes on almost none of that: drafting, snooze, calendar, multi-account, auto-reply are all anti-features.

What it competes on instead:
1. **The metaphor IS the product** — a 3D galaxy of company nodes is the inbox, not decoration on top of a list.
2. **Triage feels spatial** — clearing inbox by orbiting a galaxy and clicking nodes that shrink/dim, not scrolling a list.
3. **AI in the background, not the foreground** — Claude assigns clusters and writes labels; user never sees a chatbot.

This means table stakes for v1 are the **auth + sync + triage spine** plus **performant 3D rendering**. Everything else is in service of the metaphor.

---

## Stack (Locked)

```
Frontend     SvelteKit 2 + Svelte 5 (runes) + Threlte 7 + TypeScript 5.5 (strict)
3D           three (peerDep) + three-mesh-bvh + InstancedMesh per galaxy
Email        googleapis 140+ (server-side) + Gmail REST + OAuth2 PKCE + gmail.modify scope
AI           @anthropic-ai/sdk → Haiku 4.5 (labels), Sonnet 4.6 (cluster naming, summaries)
Embed        voyageai (voyage-3-lite), int8 quantized, cached in IndexedDB
Storage      dexie 4.x on IndexedDB (messages, embeddings, clusters, nodes, logos, syncState)
Workers      Web Worker via comlink — embed compute + clustering
Logos        Brandfetch → favicon (proxied) → letter glyph, blobs persisted
Test         Vitest + Playwright + MSW
Deploy       adapter-node first; Vercel + Vercel KV when stable
```

**Stack decisions that drive everything else:**

- **Voyage AI for embeddings, not Claude.** ~99% of clustering decisions go via cheap embedding distance. Claude is reserved for cluster naming (~12 calls total) and user-initiated summaries. This single decision is the difference between a $5 monthly bill and a $400 monthly bill.
- **Server-only secrets.** Refresh token, Anthropic key, Brandfetch key — none ever reach the browser. SvelteKit `+server.ts` routes proxy everything.
- **Browser owns email cache.** ~100k metadata rows + int8 embeddings live in IndexedDB. Server is stateless except for the encrypted OAuth refresh token. Wipe the server → redeploy → 30-second recovery.
- **InstancedMesh per galaxy + texture atlas per galaxy.** Without this, the 3D scene cannot reach 60fps with 1000+ nodes. Build it instanced from line one; refactoring later is painful.

---

## Architecture at a Glance

```
                     ┌─ Auth proxy ─────┐
                     ├─ Gmail proxy ────┤
Browser  ◄─────►  SvelteKit server  ◄──┤─ Anthropic proxy ┤◄──── External APIs
   │                                    ├─ Voyage proxy ───┤
   │                                    └─ Logo proxy ─────┘
   │
   ├── 3D Scene (Threlte, reactive)
   ├── Triage Drawer (HTML overlay)
   ├── Web Worker (embed + cluster)
   └── IndexedDB (Dexie)
        ├── messages         (Gmail metadata, thread-keyed)
        ├── embeddings       (int8 blobs, ~400MB → 40MB compressed)
        ├── clusters         (centroids + Claude-named)
        ├── companyNodes     (domain → emailCount + dominantClusterId)
        ├── logos            (image blobs, persisted forever)
        └── syncState        (historyId, lastSync, state-machine state)
```

**Three critical data flows:**

1. **Initial sync** — recent-30-days first → embed → cluster fit → galaxy renders within seconds; older history streams in background.
2. **Incremental sync** — `users.history.list` deltas every 5 min (focused) / 30 min (backgrounded); galaxy "breathes" with new nodes.
3. **Triage round-trip** — optimistic UI update in <50ms → server proxies `users.threads.modify` to Gmail → reconcile on success, revert on error.

---

## Build Order (6 Phases)

Each phase is a **vertical slice** — the owner can use the app at the end of every phase.

| # | Phase | Deliverable | Why this order |
|---|---|---|---|
| 1 | **Connect & See** | OAuth flow + list of 50 most-recent emails | Prove the auth + Gmail wiring works before building anything else. Catches refresh-token, scope, and redirect-URI bugs immediately. |
| 2 | **Persistence & Sync** | Dexie + 30-day sync + resume-after-crash + progress UI | Without persistence, every iteration is a re-sync. Get the data flywheel turning. |
| 3 | **Brains** | Worker + embeddings + k-means + Claude cluster naming | The data is now meaningful. List view groups by cluster name; "Stripe is mostly Finance." |
| 4 | **The Universe** | Threlte scene + InstancedMesh galaxies + logos + camera | The metaphor renders. This is the wow moment. |
| 5 | **Triage** | Drawer + archive/star/read/delete + Claude summaries on demand | The universe becomes actionable. Inbox-zero in 3D. |
| 6 | **Backfill & Polish** | Full-history backfill + settings + privacy disclosure + perf pass | v1 done. |

Each phase has roughly 3-5 plans (Standard granularity). Total: 18-30 plans across the milestone.

---

## What Will Bite (Top 12 Pitfalls)

Ranked by frequency × cost-to-fix-late. Full list in PITFALLS.md.

| # | Pitfall | Phase | Severity |
|---|---|---|---|
| 1 | Claude API cost explosion from naive per-email classification | 3 | $$$$ |
| 2 | One Mesh per node → 6fps with 800 nodes | 4 | Painful |
| 3 | Per-node logo texture binding kills GPU even with InstancedMesh | 4 | Painful |
| 4 | Gmail burst rate limit hit on initial 100k-email sync | 2 | Blocks sync |
| 5 | Refresh token expires after 7 days of inactivity (Testing mode) | 1 | Looks broken |
| 6 | Wrong scope (gmail.readonly) blocks delete-to-trash | 1 | Late discovery |
| 7 | Refresh token stored client-side | 1 | Security leak |
| 8 | Galaxies shuffle every reopen (non-deterministic k-means) | 3 | Mental-model break |
| 9 | 600MB of float32 embeddings in IndexedDB hits quota | 3 | Sync stops |
| 10 | Email content sent to Claude without disclosure | 1 | Trust issue |
| 11 | API keys committed to git or shipped in browser bundle | 1 | Security leak |
| 12 | Re-clustering shuffles positions while user is mid-interaction | 4/5 | Disorienting |

**Phase 1 is over-loaded with security/correctness pitfalls** — that's intentional. These shape architecture and are 10× harder to retrofit.

---

## Key Decisions That Should Be Locked Before Roadmap

These are decisions the research recommends; surface them in the next step (requirements / roadmap):

1. **Node unit = thread, not message.** Sizing, triage, and click-targets all operate on `threadId`. Matches Gmail UX and reduces node count by ~3×.
2. **Gmail scope = `gmail.modify`** (single scope, covers all triage actions, stays in Testing mode to avoid Google verification).
3. **Embed model = Voyage `voyage-3-lite`.** Store model ID alongside each embedding for future migration.
4. **k=8 initial clusters**, seeded with handpicked exemplars, frozen on recluster. New clusters require accumulated outlier mass + user confirmation.
5. **Polar layout within each galaxy** for v1. Force-directed considered for v1.x if visual is weak.
6. **Privacy disclosure on first run**, plain language, opt-in checkbox. Not buried in docs.
7. **Hard daily spend cap = $5** on Anthropic console, enforced before first Claude call.
8. **OAuth stays in Testing mode** with owner's email as the test user — avoids 4-6 week Google verification.

---

## Open Questions (for interactive scoping)

These are deliberately *not* locked in research — the human picks during requirements:

- **Polar vs force-directed layout** (default polar; force-directed only if v1 demo feels weak).
- **Node geometry** — disc with logo decal, billboarded sphere, or low-poly icosahedron. Decal-on-disc is cheapest + most legible at distance.
- **Summary trigger UX** — auto-generate when drawer opens vs explicit "Summarize" button. Cost says explicit; usability says auto. Pick one.
- **Cluster naming UX** — accept Claude's name verbatim, or pick from 3 suggestions, or let user rename.
- **Time-travel / historical view** — v1 or v2? Strong "wow," but adds complexity.
- **Delete UX** — Gmail's "Delete" is reversible for 30 days. Surface that, or let user think it's permanent?

---

## Cost / Effort Profile

| Dimension | Estimate (v1) |
|---|---|
| External API costs (one-time setup of 100k-email backfill) | <$15 if discipline holds (Voyage embed ~$2, Claude cluster naming ~$0.50, summaries vary) |
| Daily run cost after backfill | <$0.50/day for steady-state use |
| Build effort | ~6 phases, 18-30 plans, several weeks at Master Programmer cadence |
| 3D scene perf target | 60fps with 1000 instanced nodes on M-class laptop |
| First meaningful render | ≤5 seconds after auth |

---

## Confidence

- **STACK recommendations:** high confidence — these are mature 2024-2026 libraries with clear adoption.
- **ARCHITECTURE:** high confidence on component split; medium on the exact clustering algorithm (k-means with frozen centroids is a starting point, not the final answer).
- **FEATURES categorization:** high — anti-features are explicit in PROJECT.md, table stakes derived from category convergence, differentiators are the project's stated vision.
- **PITFALLS:** high — all twelve top items are documented in real Gmail/Three.js/Claude projects.

---

*Synthesized: 2026-05-16 from STACK.md, FEATURES.md, ARCHITECTURE.md, PITFALLS.md.*
