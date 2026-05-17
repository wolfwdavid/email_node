<!-- GSD:project-start source:PROJECT.md -->
## Project

**Email Node**

Email Node turns your Gmail inbox into an explorable 3D universe instead of a linear list. Senders are rendered as nodes — sized by how many emails they've sent, faced with their company logo, and grouped into topic-cluster "galaxies" (Work, Finance, Newsletters, Personal). v1 is a single-user web app for the project owner: SvelteKit + Threlte on the frontend, Gmail API as the data source, Claude API for classification, clustering, and on-demand summaries. The metaphor is Final Fantasy XIII's Crystarium crossed with a solar system: traversing your inbox should feel like reading the past, not searching a list.

**Core Value:** **Looking at the universe should immediately reveal who's been talking to you and what about — in one glance, with zero scrolling.** Every other feature is in service of that moment.

### Constraints

- **Tech stack (locked):** SvelteKit + Threlte + TypeScript on the frontend. Gmail REST API + OAuth2 for ingestion. Claude API for AI. — Decided in discovery; deviating requires a new round of architectural questioning.
- **Platform:** Web app (modern desktop browsers, Chrome/Edge/Firefox/Safari latest). — Demo + share is the priority; desktop wrapping (Tauri) is a v2 conversation if privacy or local cache demand it.
- **Audience:** Single user (the project owner). — Removes auth, multi-tenancy, billing. Any v1 design that assumes a sign-up flow is over-scoped.
- **Performance:** First meaningful render of the galaxy ≤ 5 seconds after auth completes; recent-30-days nodes visible while the rest of history streams in. Maintain ≥ 30 fps with up to ~1,000 visible nodes on a typical laptop. — The wow moment dies if the app feels slow.
- **AI cost discipline:** Embedding all emails locally / cheaply; reserving Claude API calls for cluster naming, classifications that can't be done by embedding distance, and on-demand summaries. — Full-inbox scans on a paid API are how greenfield projects accidentally generate $100 invoices.
- **Privacy disclosure:** The app must be clear (in UI copy, not just docs) that email metadata + snippets are sent to Anthropic for classification. — Single-user app, but still the owner's mailbox; trust is non-negotiable.
- **Git hygiene:** Commit messages never mention Claude, AI, Gemini, or co-authorship. Atomic commits per task. — Repository is the durable artifact.
<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->
## Technology Stack

## 1. Svelte / SvelteKit
| Choice | Version | Confidence |
|---|---|---|
| **Svelte 5** with runes (`$state`, `$derived`, `$effect`) | 5.x | High |
| **SvelteKit** | 2.16+ | High |
| **Adapter** | `@sveltejs/adapter-node` for v1; `@sveltejs/adapter-vercel` if deploying to Vercel | High |
| **TypeScript** | 5.5+ with `strict: true`, `verbatimModuleSyntax: true` | High |
| **Vite** | 6.x (SvelteKit 2 pins this) | High |
- `adapter-static` — kills server-side OAuth proxying.
- `adapter-cloudflare` for v1 — Cloudflare Workers have tight CPU time limits that hurt big-inbox sync. Reconsider only after sync is stable.
## 2. Threlte (3D)
| Choice | Version | Confidence |
|---|---|---|
| **@threlte/core** | 7.x | High |
| **@threlte/extras** | 8.x (orbit controls, HTML overlays, useTexture, useGltf) | High |
| **@threlte/flex** | optional, only if UI layout in 3D space gets complex | Low (skip v1) |
| **three** | r160-r170 range (Threlte 7 pins compatible Three.js — defer to peerDep) | High |
| **three-mesh-bvh** | latest (~0.7) for raycaster perf on 1000+ nodes | High |
- `<T.Mesh>` and especially `<InstancedMesh>` (via @threlte/extras) — one InstancedMesh per topic galaxy with hundreds of node instances. Per-instance position, scale, color set via matrix updates.
- `<OrbitControls>` from `@threlte/extras` for camera. Disable damping inertia during sync to avoid jitter perception during background work.
- `<HTML>` from `@threlte/extras` for the click-on-node triage drawer (the drawer is a Svelte component overlayed in screen space).
- `<useTexture>` for logos — preload then assign to instance material.
- One `<T.Mesh>` per email or per company node — hundreds of meshes → hundreds of draw calls → unusable. Always `InstancedMesh` for repeating geometry.
- `react-three-fiber` or `@react-three/drei` references in stackoverflow answers — Threlte syntax is similar but not identical; don't copy R3F snippets verbatim.
## 3. Gmail API Client
| Choice | Version | Confidence |
|---|---|---|
| **`googleapis` npm package** | 140+ | High |
| Direct REST via `fetch` for the hot loop (batch get) | — | Medium |
- `https://www.googleapis.com/auth/gmail.modify` — read + archive + label + star + delete-to-trash. **This is the right scope.** Do NOT request `gmail.readonly` (blocks delete) or `mail.google.com` (full access, triggers stricter Google verification review).
- `https://www.googleapis.com/auth/userinfo.email` — to display the connected account email.
- `gmail-node` (deprecated wrapper, has not tracked Gmail API changes).
- Storing tokens in browser localStorage / cookies — refresh tokens are bearer credentials.
## 4. OAuth 2.0 Flow
| Choice | Version | Confidence |
|---|---|---|
| **Hand-rolled OAuth2 in SvelteKit routes** | — | High |
| Alternative: `@auth/sveltekit` (Auth.js) | latest | Medium (overkill for single-user) |
- Local dev: `http://localhost:5173/auth/callback`
- Production: `https://<your-domain>/auth/callback`
- Create **two** OAuth clients in Google Cloud Console — one for dev, one for prod. Don't mix.
- Implicit flow (deprecated, no refresh tokens).
- Storing the OAuth client secret in browser code.
## 5. Anthropic Claude API
| Choice | Version | Confidence |
|---|---|---|
| **`@anthropic-ai/sdk`** | 0.30+ | High |
| Server-only invocation (SvelteKit `+server.ts` routes, never `+page.svelte`) | — | High (non-negotiable) |
| Workload | Model | Why |
|---|---|---|
| Email → topic-cluster label (single-token classification) | `claude-haiku-4-5-20251001` | Cheapest, fastest, and a 1-of-N classifier doesn't need Opus |
| Cluster naming (given a sample of emails, name the galaxy) | `claude-sonnet-4-6` | Needs reasoning, but it's a one-off per cluster (~12 calls total) |
| On-demand email summary | `claude-sonnet-4-6` | User-facing, latency matters, quality matters |
| Ambiguous classification fallback | `claude-sonnet-4-6` | When embedding-distance is too low to commit |
- Use **embeddings, not Claude**, to decide most cluster assignments. Claude is the fallback, not the default.
- Set `max_tokens: 16` for label classification — a single label doesn't need 1024.
- Use **prompt caching** for repeated system prompts (cluster naming uses the same system prompt 12 times).
- Hard daily spend cap configured in Anthropic console.
- Opus 4.7 for per-email classification — wildly overkill, instantly burns budget.
- Claude calls from the browser — the API key would leak. All Claude usage goes through SvelteKit server routes.
## 6. Embeddings
| Choice | Version | Confidence |
|---|---|---|
| **Voyage AI** via `voyageai` npm SDK, model `voyage-3` or `voyage-3-lite` | latest | High |
| Alternative: `@xenova/transformers` (in-browser WASM, `Xenova/all-MiniLM-L6-v2`) for offline | latest | Medium |
- Anthropic explicitly recommends Voyage AI for embeddings paired with Claude. Cleaner story.
- `voyage-3-lite` is competitive on quality, cheap on cost (~$0.02/M tokens).
- One vendor relationship for embedding+LLM versus two.
- 100k emails × 384-dim embedding × ~50ms/email in browser ≈ 80 min of CPU on first sync. Painful.
- Bundle size — the model is ~25MB.
- Keep this as the **opt-in privacy mode** for v1.1, not v1.
- Embed `subject + first 200 chars of snippet`. Not the full body.
- Cache embeddings in IndexedDB keyed by Gmail message ID. Never recompute.
- Storage: 1024-dim float32 = 4KB per email × 100k emails = 400MB. **Compress to int8** (10× smaller, ~95% quality retained) before storing.
## 7. Local Persistence
| Choice | Version | Confidence |
|---|---|---|
| **`dexie`** (IndexedDB wrapper) | 4.x | High |
| Alternative considered: `sqlocal` (SQLite via OPFS) | latest | Medium |
- `localStorage` for anything beyond a kilobyte. Quotas + sync I/O on every write.
- WebSQL (deprecated in all browsers).
## 8. Background Sync
| Choice | Version | Confidence |
|---|---|---|
| **Web Worker** for embedding compute and cluster fitting | — | High |
| **In-page async loop** (not Service Worker) for Gmail API calls | — | High |
| `comlink` for clean Worker RPC | 4.x | High |
## 9. Brandfetch Logo API
| Choice | Version | Confidence |
|---|---|---|
| **Raw `fetch` to `https://api.brandfetch.io/v2/brands/{domain}`** | — | High |
| Brandfetch official SDK | latest | Medium (unnecessary wrapper) |
- ~500 requests/day on the free tier (this is the published limit but rate-limits change — confirm with current docs).
- Each successful logo response gives you a CDN URL — that URL is the actual image, and pulling from the CDN doesn't count toward the API quota.
- **Aggressive caching is mandatory.** Once you have a logo for `stripe.com`, store the image blob in IndexedDB indefinitely. Don't re-call Brandfetch.
- Calling Brandfetch from the browser — exposes your API key. Proxy through SvelteKit `+server.ts`.
## 10. Test Stack
| Choice | Version | Confidence |
|---|---|---|
| **Vitest** (SvelteKit default) | 2.x | High |
| **Playwright** for E2E | 1.50+ | High |
| **MSW** (Mock Service Worker) for mocking Gmail/Anthropic/Brandfetch | 2.x | High |
- **Unit-test the pure logic** (clustering, layout math, sync state machine) — 80% of test value.
- **Integration-test the data flow** (Gmail mock → Dexie → cluster output) — 15%.
- **E2E-test the user-visible UX paths** in Playwright (auth flow, click-to-archive, sync progress bar) — 5%. Don't try to assert on scene geometry; assert on the DOM overlay (drawer, controls, counts).
- `users.messages.list` returning a deterministic batch
- `users.messages.get` for fixture messages
- `users.messages.batchModify` for triage actions
- `api.anthropic.com/v1/messages` returning canned classifications
- `api.brandfetch.io/v2/brands/{domain}` returning a fixture PNG
## 11. Deployment + Secrets
| Choice | Version | Confidence |
|---|---|---|
| **Vercel** for v1 with `adapter-vercel` once stable | — | Medium (any node host works) |
| Env vars: `ANTHROPIC_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `BRANDFETCH_API_KEY`, `OAUTH_REDIRECT_URI` | — | High |
| Vercel KV (or equivalent) for refresh token storage in prod | — | High |
- One Vercel project, one set of env vars, one OAuth client per environment.
- No need for a user table — the "user" is the env var values.
- No billing / Stripe / signup flow.
- Committing `.env` to git "because it's a private repo" — it will get pushed publicly eventually. Always `.env.local` (gitignored) + Vercel env vars.
## 12. Tooling / Dev Quality
| Choice | Version |
|---|---|
| **prettier** + `prettier-plugin-svelte` | 3.x |
| **eslint** + `eslint-plugin-svelte` + `typescript-eslint` | 9.x flat config |
| **husky** + **lint-staged** for pre-commit | latest |
| **commitlint** with conventional commits | latest |
## Summary Cheat Sheet
## Open Questions (defer to phase planning)
- Which clustering algorithm — HDBSCAN, k-means with semantic seeds, or Claude-assisted? (Phase: AI / Clustering)
- Whether to ship Tauri build later for local-only cache mode (post-v1).
- Embedding quantization library — manual int8 vs `@huggingface/quantization` (post-v1).
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->
## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd:quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd:debug` for investigation and bug fixing
- `/gsd:execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd:profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
