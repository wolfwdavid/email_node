# Email Node

## What This Is

Email Node turns your Gmail inbox into an explorable 3D universe instead of a linear list. Senders are rendered as nodes — sized by how many emails they've sent, faced with their company logo, and grouped into topic-cluster "galaxies" (Work, Finance, Newsletters, Personal). v1 is a single-user web app for the project owner: SvelteKit + Threlte on the frontend, Gmail API as the data source, Claude API for classification, clustering, and on-demand summaries. The metaphor is Final Fantasy XIII's Crystarium crossed with a solar system: traversing your inbox should feel like reading the past, not searching a list.

## Core Value

**Looking at the universe should immediately reveal who's been talking to you and what about — in one glance, with zero scrolling.** Every other feature is in service of that moment.

## Requirements

### Validated

- [x] Connect personal Gmail account via OAuth2 and persist credentials securely — *Validated in Phase 1: Connect & See*
- [x] Progressively sync the full inbox history: last 30 days first, older months hydrate in background — *Validated in Phase 2: Persistence & Sync (30-day window; full backfill deferred to Phase 6)*

### Active
- [ ] Group senders into company/domain nodes (e.g. all `@stripe.com` → one Stripe node)
- [ ] Cluster company nodes into topic galaxies (Work, Finance, Newsletters, Personal, …) using Claude + embeddings
- [ ] Scale each node's size by email volume it represents
- [ ] Render each node with the company's logo (Brandfetch API → favicon fallback → letter glyph)
- [ ] Display the inbox as a 3D galaxy-of-clusters scene in Threlte (camera controls: orbit, zoom, pan)
- [ ] Click a node → open a side drawer showing thread list with subjects + Claude summaries
- [ ] Triage from the drawer: Archive, Star/unstar, Mark read/unread, Delete-to-trash (delete requires confirm)
- [ ] Re-cluster / refresh layout when significant new email arrives without disrupting the user's current camera position
- [ ] Cache logos, embeddings, and Claude classifications so repeat syncs stay cheap

### Out of Scope

- **Compose / reply inside the app** — Gmail's editor is good; sending users to `gmail.com` is acceptable for v1. Avoids the entire MIME/attachments/rich-text rabbit hole.
- **Multi-account / multi-user / SaaS billing** — v1 is single-user. Auth, isolation, and Stripe come later if the demo earns it.
- **Outlook / IMAP / non-Gmail providers** — Gmail's metadata richness (labels, threads, search) is what enables the visualization quality. Other providers are a v2 conversation.
- **Local-only AI inference** — Claude API is the AI plane. Local models would gut quality at v1 and constrain platform choices. Privacy posture is documented instead.
- **Mobile-first design** — 3D galaxy navigation on phone is its own product; v1 is desktop browser.
- **Real-time push (Gmail Pub/Sub)** — polling at sensible intervals is fine for one user. Pub/Sub is a perf optimization that we don't need yet.

## Context

- **Inspiration:** Final Fantasy XIII Crystarium (spatial knowledge grid) + solar-system orbital UX. The product is the metaphor, not decoration.
- **Owner is the only user for v1.** That removes auth, multi-tenancy, billing, and onboarding from the critical path.
- **Stack chosen before research:** SvelteKit + Threlte (Three.js binding for Svelte) for the frontend; Gmail REST API for inbox data; Claude API for classification, topic-cluster naming, summaries, and any open-ended reasoning over emails. Embeddings (sentence-transformer or Claude) for fast clustering — Claude inference reserved for labels and on-demand reads to control cost.
- **"Full inbox history" is the target window.** Gmail accounts in the 10k–100k email range need a progressive sync (recent first, history streams in) and aggressive caching of logos / embeddings / classifications.
- **Privacy posture (default, revisitable):** Subject + sender + a short content snippet may be sent to Claude for classification. Full bodies are only sent when the user opens a summary. All caches stay local to the app's storage. This is a default — surface a toggle once the data flow is real.
- **Triage discipline:** v1 ships Archive, Star, Mark-read/unread, and Delete (with confirm). Anything beyond that — snooze, labels-as-actions, mute thread — is v2.
- **Gmail labels** (Important, Promotions, Updates, Forums, etc.) are used as *signals* feeding the topic clusterer, not as primary structure. The galaxies come from semantic clustering, not from Gmail's category tabs.
- **Workflow:** This project is run with the GSD discipline ([plan-first](file:///C:/Users/Mkaru/.claude/projects/C--Users-Mkaru-repos/memory/feedback_workflow.md), subagent-heavy, verification before "done," elegance over hackery). Owner persona is "Master Programmer" — staff-engineer-level rigor. Git commits never reference Claude/AI co-authorship.

## Constraints

- **Tech stack (locked):** SvelteKit + Threlte + TypeScript on the frontend. Gmail REST API + OAuth2 for ingestion. Claude API for AI. — Decided in discovery; deviating requires a new round of architectural questioning.
- **Platform:** Web app (modern desktop browsers, Chrome/Edge/Firefox/Safari latest). — Demo + share is the priority; desktop wrapping (Tauri) is a v2 conversation if privacy or local cache demand it.
- **Audience:** Single user (the project owner). — Removes auth, multi-tenancy, billing. Any v1 design that assumes a sign-up flow is over-scoped.
- **Performance:** First meaningful render of the galaxy ≤ 5 seconds after auth completes; recent-30-days nodes visible while the rest of history streams in. Maintain ≥ 30 fps with up to ~1,000 visible nodes on a typical laptop. — The wow moment dies if the app feels slow.
- **AI cost discipline:** Embedding all emails locally / cheaply; reserving Claude API calls for cluster naming, classifications that can't be done by embedding distance, and on-demand summaries. — Full-inbox scans on a paid API are how greenfield projects accidentally generate $100 invoices.
- **Privacy disclosure:** The app must be clear (in UI copy, not just docs) that email metadata + snippets are sent to Anthropic for classification. — Single-user app, but still the owner's mailbox; trust is non-negotiable.
- **Git hygiene:** Commit messages never mention Claude, AI, Gemini, or co-authorship. Atomic commits per task. — Repository is the durable artifact.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Framework: SvelteKit + Threlte | Owner-specified Svelte; Threlte is the canonical Svelte/Three.js binding | — Pending |
| Email source: Gmail API only for v1 | ~70% of consumer inboxes; cleanest metadata (labels, threads, search); fastest path to demo | — Pending |
| AI runtime: Claude API (cloud) | Highest classification quality; lets us focus on visualization, not model wrangling; fits Master Programmer rigor | — Pending |
| Node granularity: one node per company/domain | Most legible visual; obvious logo mapping; manageable node count (~hundreds, not thousands) | — Pending |
| Spatial metaphor: galaxy-of-clusters | Blends the FF13 grid feel with the solar-system orbital feel; topic galaxies make the universe legible at a glance | — Pending |
| Logo strategy: Brandfetch primary, favicon fallback | Brandfetch free tier covers most companies cleanly; favicon catches the long tail without paid APIs | — Pending |
| Triage scope: Archive + Star + Read-toggle + Delete | The four highest-value inbox actions; everything else (snooze, labels) deferred to v2 | — Pending |
| Sync strategy: progressive (recent → historical) | Owner picked full inbox history; progressive sync is the only way that doesn't waste a user's first 5 minutes | — Pending |
| Audience: single-user (project owner) v1 | Removes auth/multi-tenancy/billing; lets us prove the visualization works before productizing | — Pending |
| Composition stays in Gmail (no in-app compose) | Avoids MIME/attachments/rich-text/send-as scope creep; keeps v1 a triage app | — Pending |
| OAuth CSRF defense: HttpOnly-cookie state-equality (not HMAC) | Functionally equivalent to HMAC-signed state for a single-user app; simpler and avoids a separate signing secret | Validated Phase 1 |
| Token sealing: AES-256-GCM with `iv.tag.ct` base64 wire format | Authenticated encryption; per-call random IV; tamper-evident — meets the "never plaintext refresh tokens" constraint | Validated Phase 1 |
| Token store: swappable interface (File in dev, KV in prod) | Lets prod pick Vercel KV without rewriting the OAuth code path; keeps dev frictionless | Validated Phase 1 |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd:transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd:complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

## Current State

Phase 1 (Connect & See) complete — OAuth2 + Gmail wiring is proven end-to-end against a real account; `/universe` renders 50 most-recent threads as a plain list. Next up: Phase 2 (Persistence & Sync) — IndexedDB cache, progressive 30-day sync, resume-after-crash.

---
*Last updated: 2026-05-24 after Phase 2 completion*
