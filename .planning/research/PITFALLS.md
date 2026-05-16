# PITFALLS.md — Email Node

Domain-specific traps for the intersection of Gmail API + AI classification + 3D web visualization. Generic web-dev pitfalls are excluded — only what matters for *this* project.

Each pitfall lists:
- **Symptom** (how it surfaces)
- **Root cause** (the mistake)
- **Prevention** (the design choice)
- **Phase** (when to address it)

---

## Gmail API

### G-01: Burst rate limit hit during initial 100k-email sync
- **Symptom:** sync hangs with `429 Rate Limit Exceeded`; user sees partial galaxy frozen mid-load.
- **Root cause:** firing `users.messages.get` one-at-a-time in a tight loop blows past the 250-quota-units/sec burst limit immediately.
- **Prevention:** use the `/batch/gmail/v1` batch endpoint (100 message-gets per HTTP request). Sleep 250ms between batches as a baseline. Implement exponential backoff (1s, 2s, 4s, 8s, max 60s) on any 429 — respect `Retry-After` header verbatim if present.
- **Phase:** Phase 2 (Persistence & Sync). Build the rate-limit machinery into the Gmail proxy from day one; you cannot bolt this on after sync logic exists.

### G-02: Refresh token expires silently after 7 days
- **Symptom:** app worked yesterday, today every Gmail call returns 401.
- **Root cause:** Google's OAuth apps in "Testing" mode (which the single-user app should stay in to avoid 4-6 week verification) expire refresh tokens after 7 days of inactivity. Owner went on vacation.
- **Prevention:** detect 401 on Gmail calls → trigger re-auth flow with a "Reconnect Gmail" button (not a hard error). For the truly motivated, push the OAuth app through verification — but the daily-use pattern keeps refresh tokens alive indefinitely.
- **Phase:** Phase 1 (Connect & See). Build re-auth as the failure mode of the *first* auth flow, not a Phase 6 polish item.

### G-03: Wrong scope blocks delete-to-trash
- **Symptom:** archive works, star works, "Delete" returns 403.
- **Root cause:** requested `gmail.readonly` instead of `gmail.modify`. Or worse, `gmail.metadata` (which blocks message bodies too).
- **Prevention:** lock the scope to `gmail.modify` from Phase 1. Document it in `auth/start.ts` with a comment explaining why.
- **Phase:** Phase 1. Test all four triage actions against a throwaway email before declaring auth done.

### G-04: `historyId` mismatch after long offline period
- **Symptom:** incremental sync returns `404` with "historyId too old."
- **Root cause:** Gmail history is retained ~7 days. If the user closes the tab for 10 days and reopens, the stored historyId is invalid.
- **Prevention:** on `404` from `users.history.list`, fall back to a full re-sync of the recent window (last 30 days), then resume incremental from a fresh historyId.
- **Phase:** Phase 2 (Sync). Treat the fallback as part of the sync state machine, not an edge case.

### G-05: Threads vs messages confusion
- **Symptom:** "Stripe" node says 47 emails but Gmail's UI shows 12 threads. Or archive removes only one message from a thread, not the thread.
- **Root cause:** treating `messages` as the unit of work when the user thinks in threads.
- **Prevention:** decide early: **node sizing is by THREAD count, not message count.** Triage actions operate on `threadId` via `users.threads.modify`, not per-message. This matches Gmail UX.
- **Phase:** Phase 2. Bake the thread-as-unit decision into the schema and the Gmail proxy.

---

## OAuth / Auth

### A-01: Refresh token stored client-side
- **Symptom:** anyone with browser dev tools sees the refresh token; full inbox access leaked.
- **Root cause:** "the single user is just me, who cares" thinking → token in localStorage.
- **Prevention:** refresh tokens **never** leave the server. Browser only ever holds short-lived access tokens (or better, no tokens at all — server proxies everything).
- **Phase:** Phase 1. Non-negotiable.

### A-02: Localhost OAuth callback shared with production
- **Symptom:** prod deploy works locally with `localhost` redirect; deployed prod gets `redirect_uri_mismatch`.
- **Root cause:** one OAuth client registered with one redirect URI.
- **Prevention:** create **two** OAuth clients in Google Cloud Console — one for dev (`http://localhost:5173/auth/callback`), one for prod (`https://your-domain/auth/callback`). Inject the right client ID via env.
- **Phase:** Phase 1. Set this up the first time you authenticate, not when you deploy.

### A-03: Consent screen rejected by Google review
- **Symptom:** "we couldn't approve your scope justification" form letter from Google.
- **Root cause:** vague scope descriptions like "this app reads emails."
- **Prevention:** for v1 single-user, **stay in Testing mode** and add your email to test users. Verification review (4-6 weeks) is only needed for >100 users.
- **Phase:** Phase 1.

---

## Claude API Cost

### C-01: $400 invoice from classifying every email with Sonnet
- **Symptom:** Anthropic console shows $387 spent on the first sync.
- **Root cause:** classifying 100k emails with Sonnet at ~$3/M input tokens, naïvely sending full email body in the prompt, no caching, no spend cap.
- **Prevention:**
  - Embeddings via Voyage do the heavy lifting; Claude is only for cluster *naming* (12 calls total) and on-demand summaries (user-initiated).
  - For any per-email Claude call you cannot avoid (ambiguous cases), use Haiku, not Sonnet.
  - Send subject + 200-char snippet, not the full body.
  - Set `max_tokens: 16` for classification calls.
  - Configure prompt caching on the cluster-naming system prompt.
  - Set a **hard daily spend cap** in the Anthropic console — $5/day for v1.
- **Phase:** Phase 3 (Brains). The spend cap is set in the Anthropic dashboard before the first Claude call is made.

### C-02: Summarization runs for every email visible in the drawer
- **Symptom:** drawer is sluggish; cost ticks up by $0.50 per node click.
- **Root cause:** generating a summary for every thread in a node's list, eagerly, when the drawer opens.
- **Prevention:** summary is **lazy** — generated only when user expands a specific thread. Cache the summary in Dexie keyed by `threadId + summaryVersion`. Show a "Summarize" button instead of auto-running.
- **Phase:** Phase 5 (Triage). Build summaries as an explicit user action from the start.

### C-03: API key in browser bundle
- **Symptom:** Anthropic console shows usage from random IPs.
- **Root cause:** key referenced in client code or `PUBLIC_*` env var.
- **Prevention:** Anthropic SDK only imported in `+server.ts` routes. Use `ANTHROPIC_API_KEY` (no `PUBLIC_` prefix). Sanity-check the bundle before shipping (`grep -r "sk-ant" build/`).
- **Phase:** Phase 3.

---

## Embeddings

### E-01: Full email bodies sent to embedder
- **Symptom:** embedding bill is 10× what it should be; cluster quality degrades because long boilerplate (HTML, signatures, unsubscribe footers) dominates.
- **Root cause:** sending raw email body to Voyage instead of extracting just the meaningful chunk.
- **Prevention:** embed `subject + first 200 chars of the plain-text snippet provided by Gmail`. The snippet is already cleaned by Gmail. Don't try to be cleverer.
- **Phase:** Phase 3.

### E-02: Embeddings re-computed on every refresh
- **Symptom:** each tab reload spends $0.50 re-embedding the same emails.
- **Root cause:** no persistence layer; embeddings live in memory.
- **Prevention:** persist embeddings to Dexie keyed by Gmail message ID. Never recompute for an existing message.
- **Phase:** Phase 3.

### E-03: 600MB of float32 in IndexedDB
- **Symptom:** browser warns about storage quota; user can't sync more emails.
- **Root cause:** storing raw 1024-dim float32 embeddings × 100k emails.
- **Prevention:** quantize to int8 before storing (10× compression, ~95% quality retained for cosine similarity). Verify cluster quality didn't degrade with a small test set before committing.
- **Phase:** Phase 3.

### E-04: Embedding provider lock-in
- **Symptom:** Voyage changes pricing or deprecates `voyage-3-lite`; you have 100k embeddings tied to that exact model and no migration path.
- **Prevention:** store the embedding **model identifier** alongside each embedding in Dexie. On model change, re-embed lazily (only when a record is actually accessed) instead of all-at-once.
- **Phase:** Phase 3. Schema decision baked in from the start.

---

## Clustering

### CL-01: Galaxies shuffle every time the user opens the app
- **Symptom:** "Wait, where did Finance go? It used to be on the left."
- **Root cause:** re-running k-means from scratch on each sync — initial centroid placement is non-deterministic without seeding.
- **Prevention:** seed centroids with fixed handpicked exemplar embeddings (or save initial centroids on first run, reuse forever). On recluster, FREEZE existing centroids — only add new clusters if a large outlier mass accumulates.
- **Phase:** Phase 3.

### CL-02: Too few / too many clusters
- **Symptom:** with k=4 everything's "newsletters"; with k=20 the galaxy is noise.
- **Prevention:** start with k=8. Make k a tunable that the user can adjust in settings (with a "Re-cluster" button that warns about layout shuffle).
- **Phase:** Phase 3, settings exposed in Phase 6.

### CL-03: New cluster appears mid-session and disorients user
- **Symptom:** user is mid-archive; suddenly the galaxy expands and a new cluster appears.
- **Prevention:** new clusters are **suggested**, not auto-created. Surface as a notification: "I noticed 247 emails that don't fit existing categories — review?" User opts in.
- **Phase:** Phase 3 logic, Phase 6 UI.

---

## Threlte / Three.js Performance

### T-01: One Mesh per node → thousands of draw calls
- **Symptom:** scene runs at 6fps with 800 nodes.
- **Root cause:** rendered each node as its own `<T.Mesh>`. Three.js does one draw call per Mesh.
- **Prevention:** **InstancedMesh** is non-negotiable. One InstancedMesh per cluster (galaxy). Per-instance transform via `setMatrixAt`. Total draw calls: ~12, not ~800.
- **Phase:** Phase 4 (The Universe). Build it instanced from line one; refactoring later is painful.

### T-02: Per-node logo texture binding
- **Symptom:** even with InstancedMesh, scene is slow.
- **Root cause:** each instance pulls a different texture → GPU has to switch texture bindings → effectively per-instance draw calls.
- **Prevention:** **texture atlas per galaxy.** Pack all logos for nodes in a cluster into one 2048×2048 PNG (generated client-side). Per-instance UV offset selects the right region. Single texture binding per InstancedMesh.
- **Phase:** Phase 4.

### T-03: Synchronous logo loading blocks render
- **Symptom:** scene freezes for 5 seconds on first paint while logos download.
- **Prevention:** scene renders with placeholder textures (flat color + letter glyph) immediately. Logos load async; atlas is rebuilt when batches arrive. No blocking.
- **Phase:** Phase 4.

### T-04: Raycaster slow with thousands of instances
- **Symptom:** clicking a node has a 200ms delay.
- **Root cause:** Three.js's default raycaster does O(n) tests against all triangles.
- **Prevention:** `three-mesh-bvh` for spatial index on the InstancedMesh. Sub-millisecond picks even with 5000 instances.
- **Phase:** Phase 4.

### T-05: Memory leaks from un-disposed geometries/textures
- **Symptom:** browser tab uses 4GB after a day of use.
- **Root cause:** when reclustering or layout changes, old geometries/textures aren't `dispose()`'d.
- **Prevention:** in Threlte, geometries created via `<T.BufferGeometry>` are managed; geometries created imperatively (`new THREE.SphereGeometry()`) must be manually disposed. Use the imperative path sparingly and dispose on cleanup.
- **Phase:** Phase 4.

### T-06: SSR breaks Threlte (it's client-only)
- **Symptom:** SvelteKit dev server crashes with "WebGL is not defined" on first hit to /universe.
- **Prevention:** wrap Threlte components in `{#if browser}` from `$app/environment`, or use `+page.ts` `export const ssr = false` for routes that contain 3D.
- **Phase:** Phase 4.

### T-07: HMR breaks the Three.js scene
- **Symptom:** save a Svelte file in dev, scene goes blank or duplicates lights.
- **Root cause:** Three.js holds module-singleton state (WebGL contexts, GPU resources) that HMR can't safely replace.
- **Prevention:** in dev, set `import.meta.hot?.invalidate()` in the scene component to force a full page reload on its own HMR. Slightly worse dev DX, much fewer Heisenbugs.
- **Phase:** Phase 4.

---

## Brandfetch / Logos

### L-01: Free tier daily limit hit on first sync
- **Symptom:** after 500 unique domains, Brandfetch returns 429; rest of the inbox has no logos.
- **Prevention:** **cache aggressively, persist forever.** Once you have a logo blob for a domain, store it in Dexie's `logos` table indefinitely. Subsequent runs only call Brandfetch for *new* domains.
- **Phase:** Phase 4.

### L-02: Domain has no logo (small senders, personal addresses)
- **Symptom:** ~30% of nodes are blank tiles.
- **Prevention:** fallback chain — Brandfetch → favicon (`https://{domain}/favicon.ico`, proxied through SvelteKit for CORS) → letter glyph (first character of the domain, rendered to a canvas with a deterministic color). Glyph is the final fallback; it never fails.
- **Phase:** Phase 4.

### L-03: Cross-origin favicon fetching fails in browser
- **Symptom:** favicon URLs all 404 with CORS errors in DevTools.
- **Prevention:** all logo/favicon fetching goes through `/api/logos/:domain` on the SvelteKit server. Server can fetch any URL; CORS doesn't apply server-side.
- **Phase:** Phase 4.

### L-04: Logo URLs change over time
- **Symptom:** old cached URL 404s after months.
- **Prevention:** cache the **image blob**, not the URL. The blob is the source of truth in IndexedDB.
- **Phase:** Phase 4.

---

## Sync UX

### S-01: User stares at a spinner with no progress feedback
- **Symptom:** sync takes 5 minutes; user assumes app is broken; closes tab.
- **Prevention:** honest progress: "Loading 12,431 of 87,209 emails", percent, ETA. Update every batch. Better than a marquee spinner.
- **Phase:** Phase 2.

### S-02: Galaxy positions shift while user is interacting
- **Symptom:** user is hovering over a node when background sync triggers a re-layout; everything jumps.
- **Prevention:** re-layout only happens on (a) explicit user request or (b) when user hasn't interacted for 30+ seconds. New nodes appear in-place without disturbing existing positions.
- **Phase:** Phase 4/5.

### S-03: Mid-sync rate-limit failure forces re-sync from zero
- **Symptom:** sync got 80% done, hit a 429, restart wipes progress.
- **Prevention:** persist sync state (last completed page token) every batch. Resume from the last successful checkpoint.
- **Phase:** Phase 2.

---

## Privacy / Trust

### P-01: Email content sent to Anthropic without disclosure
- **Symptom:** user (the owner, but also any future co-user) doesn't realize subjects + snippets go to a third party.
- **Prevention:** privacy disclosure in the UI **on first run**, not buried in a docs page. Plain language: "This app sends email subjects + short previews to Anthropic's API for classification. Email bodies are sent only when you explicitly request a summary." Acceptance is a checkbox, not a click-through.
- **Phase:** Phase 1 (auth screen) and Phase 6 (settings).

### P-02: Email subjects in error logs
- **Symptom:** Sentry / Vercel logs leak subjects when something throws.
- **Prevention:** error reporting redacts `subject`, `body`, `snippet`, `from`, `to` fields before logging. Build a wrapper that scrubs by default; opt-in unredacted via env flag for local debugging only.
- **Phase:** Phase 1 once any logging is set up.

### P-03: API keys committed to git
- **Symptom:** GitHub Secret Scanning emails you about a leaked Anthropic key.
- **Prevention:** `.env.local` (gitignored). Pre-commit hook scans for `sk-ant-`, `AIza`, `voyage-`. Husky + a simple grep is enough.
- **Phase:** Phase 1.

---

## SvelteKit + Threlte Integration

### I-01: Svelte 4 patterns copy-pasted into Svelte 5
- **Symptom:** stores don't react, `$:` reactive statements throw errors.
- **Prevention:** the project is **Svelte 5 only.** Use `$state`, `$derived`, `$effect` — not `writable` / `$:`. Lint rules block legacy syntax.
- **Phase:** Phase 1.

### I-02: Threlte components crash on SSR
- Same as T-06 — covered above.

---

## Data Architecture

### D-01: IndexedDB schema migration corrupts cache
- **Symptom:** dev changes Dexie schema, deploys, all users (the one user) lose their cache.
- **Prevention:** Dexie has explicit `version()` + `upgrade()` callbacks. Test migrations against a snapshot of real data before deploying. Always provide a "reset and re-sync" recovery button.
- **Phase:** Phase 2 (schema) onward.

### D-02: No "clear cache and re-sync" recovery
- **Symptom:** something's broken, no easy way to start fresh, owner manually deletes the IndexedDB from DevTools.
- **Prevention:** Settings page (Phase 6) has a "Reset everything" button: clears Dexie, revokes Gmail token, walks through fresh auth.
- **Phase:** Phase 6 latest; consider in Phase 2.

### D-03: Email bodies cached unencrypted on a shared device
- **Symptom:** owner uses the app on a shared laptop; bodies are readable via browser DevTools.
- **Prevention:** **don't cache bodies.** Subject + snippet only. Bodies are fetched on-demand from Gmail when the user opens a thread, never persisted.
- **Phase:** Phase 2 schema, Phase 5 UX.

---

## Single-User Overconfidence

### U-01: No error visibility
- **Symptom:** "it just stopped working" — no logs, no metrics, no idea why.
- **Prevention:** even for a single-user app, pipe errors to a local rolling log in Dexie (`errors` table, ring buffer of last 100). Settings page can export it.
- **Phase:** Phase 1 (basic logging), Phase 6 (export UI).

### U-02: No backup of the universe
- **Symptom:** Chrome profile resets, IndexedDB gone, months of clustering work lost.
- **Prevention:** Settings page (Phase 6) has "Export universe as JSON" — downloads a snapshot of clusters, node assignments, names. Sync can rehydrate emails from Gmail; the *clustering decisions* are the precious thing.
- **Phase:** Phase 6.

### U-03: Production deploy with dev OAuth client
- **Symptom:** prod OAuth callback fails because env vars are pointing at the dev client.
- **Prevention:** SvelteKit `+layout.server.ts` asserts env vars match expected production hostnames on boot. Fail loud, not silent.
- **Phase:** Phase 1.

---

## Phase Mapping Summary

| Phase | Pitfalls to address |
|---|---|
| **Phase 1 — Connect & See** | G-02, G-03, A-01, A-02, A-03, C-03, P-01, P-02, P-03, I-01, U-03 |
| **Phase 2 — Persistence & Sync** | G-01, G-04, G-05, S-01, S-03, D-01, D-03, U-01 |
| **Phase 3 — Brains** | C-01, C-02, E-01, E-02, E-03, E-04, CL-01, CL-02, CL-03 |
| **Phase 4 — The Universe** | T-01, T-02, T-03, T-04, T-05, T-06, T-07, L-01, L-02, L-03, L-04, S-02 |
| **Phase 5 — Triage** | C-02 (lazy summarization) |
| **Phase 6 — Backfill & Polish** | D-02, U-02 |

Don't push Phase 1 pitfalls (especially A-01, C-03, P-01) to "later" — they shape the architecture and are 10× more expensive to retrofit.

---

*Authored: 2026-05-16. Specific to Email Node's exact intersection of Gmail + Claude + Threlte + 100k-email scale.*
