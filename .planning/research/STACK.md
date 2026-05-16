# STACK.md — Email Node

Concrete library + version recommendations for the AI-powered 3D inbox visualization web app. Locked decisions (SvelteKit + Svelte 5 + Threlte 7 + Gmail REST API + Anthropic Claude API + Brandfetch) are *not* re-litigated here — this doc fills in everything else.

**Version policy:** versions noted are current to Jan 2026. Confirm exact latest in package.json during the install phase — minor versions move fast and this doc is a snapshot.

---

## 1. Svelte / SvelteKit

| Choice | Version | Confidence |
|---|---|---|
| **Svelte 5** with runes (`$state`, `$derived`, `$effect`) | 5.x | High |
| **SvelteKit** | 2.16+ | High |
| **Adapter** | `@sveltejs/adapter-node` for v1; `@sveltejs/adapter-vercel` if deploying to Vercel | High |
| **TypeScript** | 5.5+ with `strict: true`, `verbatimModuleSyntax: true` | High |
| **Vite** | 6.x (SvelteKit 2 pins this) | High |

**Why Svelte 5 over Svelte 4:** Threlte 7 was rewritten on runes; using Svelte 4 forces Threlte 6 which is in maintenance. Owner wants the latest stack.

**Why adapter-node over adapter-vercel for v1:** OAuth refresh tokens and the email cache might live server-side; node adapter gives you the full long-running process. Switch to Vercel adapter only once the architecture confirms KV-based token storage. Both work — `adapter-node` is just more flexible for "I don't know my hosting yet."

**Anti-recommendation — do NOT use:**
- `adapter-static` — kills server-side OAuth proxying.
- `adapter-cloudflare` for v1 — Cloudflare Workers have tight CPU time limits that hurt big-inbox sync. Reconsider only after sync is stable.

---

## 2. Threlte (3D)

| Choice | Version | Confidence |
|---|---|---|
| **@threlte/core** | 7.x | High |
| **@threlte/extras** | 8.x (orbit controls, HTML overlays, useTexture, useGltf) | High |
| **@threlte/flex** | optional, only if UI layout in 3D space gets complex | Low (skip v1) |
| **three** | r160-r170 range (Threlte 7 pins compatible Three.js — defer to peerDep) | High |
| **three-mesh-bvh** | latest (~0.7) for raycaster perf on 1000+ nodes | High |

**Required for this app:**
- `<T.Mesh>` and especially `<InstancedMesh>` (via @threlte/extras) — one InstancedMesh per topic galaxy with hundreds of node instances. Per-instance position, scale, color set via matrix updates.
- `<OrbitControls>` from `@threlte/extras` for camera. Disable damping inertia during sync to avoid jitter perception during background work.
- `<HTML>` from `@threlte/extras` for the click-on-node triage drawer (the drawer is a Svelte component overlayed in screen space).
- `<useTexture>` for logos — preload then assign to instance material.

**Why Threlte 7 over raw Three.js:** owner picked Svelte; Threlte is the canonical Svelte binding. Skipping it means re-implementing the reactive scene-graph wiring.

**Anti-recommendation — do NOT use:**
- One `<T.Mesh>` per email or per company node — hundreds of meshes → hundreds of draw calls → unusable. Always `InstancedMesh` for repeating geometry.
- `react-three-fiber` or `@react-three/drei` references in stackoverflow answers — Threlte syntax is similar but not identical; don't copy R3F snippets verbatim.

---

## 3. Gmail API Client

| Choice | Version | Confidence |
|---|---|---|
| **`googleapis` npm package** | 140+ | High |
| Direct REST via `fetch` for the hot loop (batch get) | — | Medium |

**Why `googleapis`:** First-party Google client. Handles OAuth token refresh automatically. Strong TypeScript types. Universally documented.

**The escape hatch:** for the high-throughput batch endpoint (`/batch/gmail/v1`), call raw `fetch` from server-side routes. The `googleapis` batch wrapper is awkward; raw multipart-mixed batch requests are ~30 lines and much clearer.

**Scopes (lock these in):**
- `https://www.googleapis.com/auth/gmail.modify` — read + archive + label + star + delete-to-trash. **This is the right scope.** Do NOT request `gmail.readonly` (blocks delete) or `mail.google.com` (full access, triggers stricter Google verification review).
- `https://www.googleapis.com/auth/userinfo.email` — to display the connected account email.

**Token storage:** server-side only, encrypted at rest. For a single-user app: a `.env` refresh token is acceptable for solo dev; once deployed, use a server-side KV (Vercel KV, Cloudflare KV, or a small SQLite file owned by SvelteKit) with at-rest encryption.

**Anti-recommendation — do NOT use:**
- `gmail-node` (deprecated wrapper, has not tracked Gmail API changes).
- Storing tokens in browser localStorage / cookies — refresh tokens are bearer credentials.

---

## 4. OAuth 2.0 Flow

| Choice | Version | Confidence |
|---|---|---|
| **Hand-rolled OAuth2 in SvelteKit routes** | — | High |
| Alternative: `@auth/sveltekit` (Auth.js) | latest | Medium (overkill for single-user) |

**Why hand-rolled:** single-user app + only one provider (Google) + only one user identity to manage. Auth.js is built for multi-provider, multi-user SaaS — it adds a session DB layer you don't need. ~80 lines of code: redirect to Google, accept callback, exchange code for tokens, store refresh token, done.

**Use PKCE** (Proof Key for Code Exchange) — required for installed/native and recommended for web. Google supports it.

**Redirect URI strategy:**
- Local dev: `http://localhost:5173/auth/callback`
- Production: `https://<your-domain>/auth/callback`
- Create **two** OAuth clients in Google Cloud Console — one for dev, one for prod. Don't mix.

**Google verification:** `gmail.modify` is a "Sensitive" scope. For a single-user app (only your own Google account), keep the OAuth app in "Testing" mode with your email in the test users list. **This avoids the 4–6 week verification review.** Refresh tokens in testing mode expire after 7 days of inactivity — acceptable for an app you use daily.

**Anti-recommendation — do NOT use:**
- Implicit flow (deprecated, no refresh tokens).
- Storing the OAuth client secret in browser code.

---

## 5. Anthropic Claude API

| Choice | Version | Confidence |
|---|---|---|
| **`@anthropic-ai/sdk`** | 0.30+ | High |
| Server-only invocation (SvelteKit `+server.ts` routes, never `+page.svelte`) | — | High (non-negotiable) |

**Model recommendations per workload:**

| Workload | Model | Why |
|---|---|---|
| Email → topic-cluster label (single-token classification) | `claude-haiku-4-5-20251001` | Cheapest, fastest, and a 1-of-N classifier doesn't need Opus |
| Cluster naming (given a sample of emails, name the galaxy) | `claude-sonnet-4-6` | Needs reasoning, but it's a one-off per cluster (~12 calls total) |
| On-demand email summary | `claude-sonnet-4-6` | User-facing, latency matters, quality matters |
| Ambiguous classification fallback | `claude-sonnet-4-6` | When embedding-distance is too low to commit |

**Cost discipline (non-negotiable):**
- Use **embeddings, not Claude**, to decide most cluster assignments. Claude is the fallback, not the default.
- Set `max_tokens: 16` for label classification — a single label doesn't need 1024.
- Use **prompt caching** for repeated system prompts (cluster naming uses the same system prompt 12 times).
- Hard daily spend cap configured in Anthropic console.

**Anti-recommendation — do NOT use:**
- Opus 4.7 for per-email classification — wildly overkill, instantly burns budget.
- Claude calls from the browser — the API key would leak. All Claude usage goes through SvelteKit server routes.

---

## 6. Embeddings

| Choice | Version | Confidence |
|---|---|---|
| **Voyage AI** via `voyageai` npm SDK, model `voyage-3` or `voyage-3-lite` | latest | High |
| Alternative: `@xenova/transformers` (in-browser WASM, `Xenova/all-MiniLM-L6-v2`) for offline | latest | Medium |

**Why Voyage AI over OpenAI embeddings:**
- Anthropic explicitly recommends Voyage AI for embeddings paired with Claude. Cleaner story.
- `voyage-3-lite` is competitive on quality, cheap on cost (~$0.02/M tokens).
- One vendor relationship for embedding+LLM versus two.

**Why not in-browser embeddings (`@xenova/transformers`):**
- 100k emails × 384-dim embedding × ~50ms/email in browser ≈ 80 min of CPU on first sync. Painful.
- Bundle size — the model is ~25MB.
- Keep this as the **opt-in privacy mode** for v1.1, not v1.

**Embed strategy:**
- Embed `subject + first 200 chars of snippet`. Not the full body.
- Cache embeddings in IndexedDB keyed by Gmail message ID. Never recompute.
- Storage: 1024-dim float32 = 4KB per email × 100k emails = 400MB. **Compress to int8** (10× smaller, ~95% quality retained) before storing.

---

## 7. Local Persistence

| Choice | Version | Confidence |
|---|---|---|
| **`dexie`** (IndexedDB wrapper) | 4.x | High |
| Alternative considered: `sqlocal` (SQLite via OPFS) | latest | Medium |

**Why Dexie over raw IndexedDB:** human-writable schema definitions, painless migrations, good TypeScript types, mature (10+ years). Raw IndexedDB API is a punishment.

**Why Dexie over sqlocal (SQLite-in-browser):** sqlocal is more powerful (real SQL, joins, indexes you control) but adds a WASM bundle and an OPFS-only restriction. Email Node's queries are simple (filter by cluster, filter by sender, sort by date) — Dexie's index API handles these natively. Revisit sqlocal if v1.1 needs complex analytical queries.

**Suggested schema (Dexie):**
```typescript
db.version(1).stores({
  messages: 'id, threadId, senderDomain, internalDate, [senderDomain+internalDate]',
  embeddings: 'messageId',  // compressed int8 blob
  companyNodes: 'domain, clusterId, emailCount',
  clusters: 'id, name',
  logos: 'domain',  // blob: Uint8Array, fetchedAt: number
  syncState: '++id, historyId, lastSyncedAt'
});
```

**Anti-recommendation — do NOT use:**
- `localStorage` for anything beyond a kilobyte. Quotas + sync I/O on every write.
- WebSQL (deprecated in all browsers).

---

## 8. Background Sync

| Choice | Version | Confidence |
|---|---|---|
| **Web Worker** for embedding compute and cluster fitting | — | High |
| **In-page async loop** (not Service Worker) for Gmail API calls | — | High |
| `comlink` for clean Worker RPC | 4.x | High |

**Why Web Worker for compute:** keeps the 3D scene at 60fps while embeddings are computed on a different thread. Without this, the galaxy stutters during sync.

**Why NOT Service Worker for sync:** Service Workers are for offline / PWA install. Email Node v1 is online-only; Service Worker adds complexity without payoff. Reconsider for v2 offline mode.

**Why NOT a separate Node worker process:** single-user app, no need to scale beyond what the browser tab + SvelteKit server can do.

---

## 9. Brandfetch Logo API

| Choice | Version | Confidence |
|---|---|---|
| **Raw `fetch` to `https://api.brandfetch.io/v2/brands/{domain}`** | — | High |
| Brandfetch official SDK | latest | Medium (unnecessary wrapper) |

**Why raw fetch:** the SDK adds ~50KB for two endpoints. A 10-line `getLogo(domain)` wrapper is clearer.

**Free tier reality (verify before signing up):**
- ~500 requests/day on the free tier (this is the published limit but rate-limits change — confirm with current docs).
- Each successful logo response gives you a CDN URL — that URL is the actual image, and pulling from the CDN doesn't count toward the API quota.
- **Aggressive caching is mandatory.** Once you have a logo for `stripe.com`, store the image blob in IndexedDB indefinitely. Don't re-call Brandfetch.

**Fallback chain (implement in this order):**
1. Brandfetch — try first
2. `https://{domain}/favicon.ico` — proxied through SvelteKit (CORS) — fetch and cache
3. Letter glyph — first letter of domain on a flat-color tile, rendered to a canvas, used as texture

**Anti-recommendation:**
- Calling Brandfetch from the browser — exposes your API key. Proxy through SvelteKit `+server.ts`.

---

## 10. Test Stack

| Choice | Version | Confidence |
|---|---|---|
| **Vitest** (SvelteKit default) | 2.x | High |
| **Playwright** for E2E | 1.50+ | High |
| **MSW** (Mock Service Worker) for mocking Gmail/Anthropic/Brandfetch | 2.x | High |

**3D testing reality:** visual diffing on 3D scenes is hard (non-determinism in rendering). Realistic approach:
- **Unit-test the pure logic** (clustering, layout math, sync state machine) — 80% of test value.
- **Integration-test the data flow** (Gmail mock → Dexie → cluster output) — 15%.
- **E2E-test the user-visible UX paths** in Playwright (auth flow, click-to-archive, sync progress bar) — 5%. Don't try to assert on scene geometry; assert on the DOM overlay (drawer, controls, counts).

**MSW handlers needed:**
- `users.messages.list` returning a deterministic batch
- `users.messages.get` for fixture messages
- `users.messages.batchModify` for triage actions
- `api.anthropic.com/v1/messages` returning canned classifications
- `api.brandfetch.io/v2/brands/{domain}` returning a fixture PNG

---

## 11. Deployment + Secrets

| Choice | Version | Confidence |
|---|---|---|
| **Vercel** for v1 with `adapter-vercel` once stable | — | Medium (any node host works) |
| Env vars: `ANTHROPIC_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `BRANDFETCH_API_KEY`, `OAUTH_REDIRECT_URI` | — | High |
| Vercel KV (or equivalent) for refresh token storage in prod | — | High |

**Single-user simplifications:**
- One Vercel project, one set of env vars, one OAuth client per environment.
- No need for a user table — the "user" is the env var values.
- No billing / Stripe / signup flow.

**Anti-recommendation:**
- Committing `.env` to git "because it's a private repo" — it will get pushed publicly eventually. Always `.env.local` (gitignored) + Vercel env vars.

---

## 12. Tooling / Dev Quality

| Choice | Version |
|---|---|
| **prettier** + `prettier-plugin-svelte` | 3.x |
| **eslint** + `eslint-plugin-svelte` + `typescript-eslint` | 9.x flat config |
| **husky** + **lint-staged** for pre-commit | latest |
| **commitlint** with conventional commits | latest |

Pre-commit runs: lint, format, type-check. Skip running tests pre-commit (too slow); run them pre-push.

---

## Summary Cheat Sheet

```
Frontend:    SvelteKit 2 + Svelte 5 + Threlte 7 + TypeScript 5.5
3D:          three (peerDep) + three-mesh-bvh + InstancedMesh per galaxy
Email:       googleapis 140+ (server-side), gmail.modify scope, OAuth2 + PKCE
AI:          @anthropic-ai/sdk (Haiku 4.5 for labels, Sonnet 4.6 for naming/summaries)
Embed:       voyageai (voyage-3-lite), compress to int8, cache in IndexedDB
Storage:     dexie 4.x on IndexedDB
Workers:     Web Worker (comlink) for embed compute and clustering
Logos:       Brandfetch → favicon → letter glyph, proxied through SvelteKit
Test:        Vitest + Playwright + MSW
Deploy:      adapter-node first; Vercel + Vercel KV when stable
```

---

## Open Questions (defer to phase planning)

- Which clustering algorithm — HDBSCAN, k-means with semantic seeds, or Claude-assisted? (Phase: AI / Clustering)
- Whether to ship Tauri build later for local-only cache mode (post-v1).
- Embedding quantization library — manual int8 vs `@huggingface/quantization` (post-v1).

---

*Authored: 2026-05-16 based on Jan 2026 knowledge. Verify all versions against npm/official docs before installing.*
