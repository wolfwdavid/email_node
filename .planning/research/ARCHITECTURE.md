# ARCHITECTURE.md — Email Node

System structure, data flow, and build order for the AI-powered 3D inbox visualization web app. Greenfield, single-user v1.

---

## 1. Components

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser (SvelteKit)                      │
│                                                                 │
│  ┌──────────────┐   ┌──────────────┐   ┌──────────────────┐    │
│  │  3D Scene    │   │  Triage UI   │   │  Status / Sync   │    │
│  │  (Threlte)   │   │  (drawer)    │   │  (progress bar)  │    │
│  └──────┬───────┘   └──────┬───────┘   └────────┬─────────┘    │
│         │                  │                    │              │
│         └──────────────────┼────────────────────┘              │
│                            │                                   │
│  ┌─────────────────────────▼──────────────────────────────┐    │
│  │  Reactive Store Layer (Svelte 5 runes + Dexie live)   │    │
│  └─────────────────────────┬──────────────────────────────┘    │
│                            │                                   │
│  ┌──────────────────┐   ┌──▼─────────────────┐   ┌──────────┐  │
│  │  Web Worker:     │   │  IndexedDB         │   │  Logo    │  │
│  │  Embed +         │◄──┤  (Dexie)           │◄──┤  Cache   │  │
│  │  Cluster fit     │   │  messages, embeds, │   │  (blobs) │  │
│  └────────┬─────────┘   │  clusters, nodes   │   └──────────┘  │
│           │             └────────────────────┘                 │
└───────────┼────────────────────────────────────────────────────┘
            │
            │ fetch (Anthropic, Voyage)
            │
┌───────────▼────────────────────────────────────────────────────┐
│                  SvelteKit Server Routes                       │
│                                                                │
│  /auth/start       /auth/callback     /api/sync                │
│  /api/gmail/*      /api/anthropic/*   /api/logos/*             │
│                                                                │
│  - OAuth flow + token refresh                                  │
│  - Gmail API proxy (server-only secrets)                       │
│  - Anthropic API proxy (server-only key)                       │
│  - Brandfetch + favicon fetcher (CORS workaround)              │
└────────────┬───────────────────────────────────────────────────┘
             │
   ┌─────────┼──────────────┬─────────────────┬────────────────┐
   ▼         ▼              ▼                 ▼                ▼
 Gmail   Anthropic       Voyage AI         Brandfetch       Token
 REST    API             (embeddings)      (logos)          Store
 API                                                        (KV)
```

### Component roles

| Component | Owns | Doesn't own |
|---|---|---|
| **Auth module** (server) | OAuth flow, refresh token, scope grants | Anything about email content |
| **Gmail proxy** (server `+server.ts`) | Authenticated Gmail REST calls, batch endpoint, rate-limit retry | Caching, business logic |
| **Anthropic proxy** (server `+server.ts`) | Claude API calls, prompt caching, spend cap enforcement | Decision-making about which emails get classified |
| **Brandfetch + favicon proxy** (server) | CORS-safe logo fetching, fallback chain | Logo image storage (browser-side) |
| **Sync engine** (browser orchestration) | "What needs syncing?" — list → batch metadata → enqueue for embed → cluster assign | Gmail mechanics (delegated to proxy) |
| **Web Worker (embed/cluster)** | Embedding API calls + cluster centroid math | UI, DOM, anything reactive |
| **IndexedDB layer** (Dexie) | Email metadata, embeddings (compressed), cluster assignments, logo blobs, sync state | Network |
| **Reactive store layer** | Svelte 5 `$state` derived from Dexie live queries; what the 3D scene + drawer subscribe to | Persistence |
| **3D scene** (Threlte) | Galaxy positions, InstancedMesh updates, camera, picking | State; reacts to stores |
| **Triage UI** | Drawer, action buttons, optimistic state updates | Persistence/network — dispatches to Gmail proxy + Dexie writer |

### Why this split

- **Server routes own all secrets.** Anthropic key, OAuth client secret, Brandfetch key never leave the server. Browser only ever talks to `+server.ts` routes.
- **Browser owns email cache.** All ~100k metadata rows + embeddings live in IndexedDB. Server is stateless (modulo OAuth tokens) so it can be redeployed without losing user data. Privacy bonus: the user's inbox isn't sitting in our DB.
- **Worker owns CPU-bound work.** Embedding API calls (waiting on Voyage) + cluster centroid recomputation. Keeps the 3D scene smooth during sync.
- **Reactive layer is thin.** Don't build a full state-management library; Svelte 5 runes + Dexie's `liveQuery` covers it.

---

## 2. Data Flow

### A. Initial sync (cold start)

```
1. User clicks "Connect Gmail"
   → /auth/start → Google consent → /auth/callback
   → Server exchanges code for refresh+access tokens
   → Server stores refresh token (encrypted)
   → Browser navigates to /universe

2. Browser checks IndexedDB syncState → empty
   → Browser POST /api/sync/start
   → Server returns historyId baseline

3. Recent window first (30 days):
   → Server calls users.messages.list (q="newer_than:30d")
   → Returns ~hundreds-thousands of message IDs
   → Server batch-fetches metadata via /batch/gmail/v1 (100 IDs/batch)
   → Streams results back to browser as SSE
   → Browser writes each batch to Dexie.messages
   → Browser enqueues each new email to Worker.embedQueue

4. Web Worker embed loop:
   → Pops N emails (batch size: 32)
   → Calls /api/voyage/embed (proxied) with subject + 200-char snippet
   → Receives float32[1024] back per email
   → Quantizes to int8, writes to Dexie.embeddings

5. Initial cluster fit:
   → Once 30-day batch has ≥500 embeddings, Worker runs cluster fit:
     - k-means with k=8 (initial galaxies)
     - Save cluster centroids to Dexie.clusters
     - Assign each email's clusterId
   → Browser triggers Claude to name each cluster (one Sonnet call per cluster ≈ 8 calls)
   → Cluster names persist; rendered as galaxy labels

6. Aggregate to company nodes:
   → Group messages by senderDomain
   → For each domain, compute: emailCount, dominantClusterId (vote)
   → Write to Dexie.companyNodes
   → Trigger logo fetch for each new domain (Brandfetch → favicon → glyph)

7. Render galaxy:
   → 3D scene reactive store reads companyNodes
   → InstancedMesh per cluster, instance = company node
   → Position: cluster centroid + intra-cluster offset (force-directed or random-jitter)
   → Scale: f(emailCount)  e.g. cbrt(count) clamped
   → Texture: logo blob (or placeholder while fetching)

8. Historical backfill (background):
   → Server continues paging older messages
   → Same pipeline (metadata → embed → cluster assign → company node update)
   → Galaxy grows progressively; new nodes appear, existing nodes grow

9. Recluster checkpoint:
   → After each 5k new embeddings, Worker reseeds k-means but FREEZES existing centroids
   → New emails are assigned to nearest existing centroid
   → Only spawn a new cluster if a critical mass of outliers accumulates (≥200 emails
     beyond max centroid distance) — and even then, ask user to confirm
   → This keeps the user's mental map of the galaxy stable
```

### B. Incremental sync (warm start, periodic poll)

```
1. App opens, reads Dexie.syncState.historyId
2. POST /api/sync/incremental?historyId=<lastKnown>
3. Server calls users.history.list(startHistoryId=<lastKnown>)
4. For each change:
   - messagesAdded → fetch metadata, embed, cluster-assign, update node
   - messagesDeleted → mark in Dexie (or hard-delete based on UX choice)
   - labelsAdded/Removed → update message row
5. Browser receives stream of deltas, applies to Dexie
6. Reactive store re-renders affected nodes (the galaxy "breathes")
7. Update Dexie.syncState.historyId

Poll cadence: every 5 minutes when tab is focused, every 30 when backgrounded.
```

### C. Triage action round-trip (user clicks Archive)

```
1. User clicks Archive on a thread in the drawer
2. UI optimistically:
   - Updates Dexie.messages.where('threadId').modify({...remove INBOX label})
   - This triggers reactive store update → 3D node may shrink/dim if all thread emails archived
3. Browser POSTs /api/gmail/modify with batchModify payload
4. Server proxies to Gmail batchModify endpoint
5. On 200: nothing more to do (Dexie already matches Gmail state)
6. On error: revert Dexie change, toast user, log to local error stream

Latency budget: optimistic render in <50ms, network confirmation in <2s.
```

---

## 3. Single-User Architectural Simplifications

Things this app does NOT need because there's exactly one user:

| Don't need | Because |
|---|---|
| User table / sessions DB | The "user" is the env var values + the deployed refresh token |
| Multi-tenancy isolation | One tenant ever |
| Stripe / billing | No paying customers |
| User onboarding flow | Owner is the user; can read the README |
| Granular consent screens / GDPR export | Owner consents by deploying |
| Account recovery / password reset | OAuth refresh + re-auth via Google |
| Per-user feature flags | Just edit code |
| Server-side email cache | IndexedDB is enough; no need to scale to N users |

**Where the simplification helps most:** the server is *stateless* except for one encrypted refresh token. Wipe the server, redeploy, re-auth — total recovery time is ~30 seconds. The user's universe lives in the browser.

---

## 4. Sync Engine Design

**State machine** (lives in browser; persists in Dexie.syncState):

```
States: idle → fetching_recent → fetching_history → live (incremental)

Transitions:
- idle + user_auth → fetching_recent
- fetching_recent + recent_done → fetching_history (background)
- fetching_history + history_done → live
- live + interval_tick → live (incremental poll)
- any + auth_error → idle (re-auth required)
- any + rate_limit → wait, backoff, retry same state
```

**Rate-limit strategy:**
- Honor `Retry-After` headers from Gmail.
- Exponential backoff: 1s, 2s, 4s, 8s, capped at 60s.
- Daily quota: 1B units/user — generous; per-second burst (250) is the realistic constraint.
- Batch endpoint: 100 messages per `/batch/gmail/v1` request — use this for `messages.get`, not individual calls.

**Resume after crash:**
- Sync state persists every N batches (Dexie write).
- On reload, resume from last persisted state — never re-fetch what's already in Dexie.

---

## 5. Classification + Clustering Pipeline

**Phase 1 (initial seed):** k=8 clusters via k-means on first 500+ embeddings. Seed centroids with the embeddings of a few hand-picked emails ("a receipt", "a calendar invite", "a code review", etc.) for stable starting points.

**Phase 2 (Claude names them):** Sample 5 representative emails per cluster (closest to centroid), feed to Sonnet with a prompt like "Name this email category in 1-3 words: [samples]". Store name in `clusters.name`.

**Phase 3 (steady state):** new emails go to nearest existing centroid by cosine distance. Above a distance threshold, mark as "uncategorized" and either:
- (a) accumulate in a holding bucket until ≥200 uncategorized → trigger a new-cluster suggestion to the user, or
- (b) ask Claude to assign to the best existing cluster.

**Company node assignment:** deterministic — group by `senderDomain`. The node's `dominantClusterId` is the mode of its emails' cluster assignments.

**Layout within a galaxy:** for v1, simple polar layout — cluster centroid is the galaxy center, nodes at distance proportional to `1 - mean_cosine_distance_to_centroid`, angle by hash of domain. This is **deterministic** (same inbox → same layout) and **cheap** (no force-directed simulation per frame).

If polar layout looks weak, upgrade to force-directed within each galaxy — but only after v1 metrics confirm the visual.

---

## 6. 3D Scene Architecture

**Scene graph hierarchy:**

```
<Scene>
  <Camera />  // PerspectiveCamera with OrbitControls
  <Lights />  // ambient + point
  <Galaxy clusterId={c1}>
    <InstancedMesh
      geometry={sphereOrDisc}
      material={atlasMaterial(c1)}
      count={c1.nodes.length}
      onInstanceClick={handleNodeClick}
    />
    <GalaxyLabel position={c1.center} text={c1.name} />
  </Galaxy>
  <Galaxy clusterId={c2}>...</Galaxy>
  // ... one Galaxy per cluster, 8-12 of them

  <HTMLOverlay>
    <TriageDrawer />
    <SyncStatus />
  </HTMLOverlay>
</Scene>
```

**Performance discipline (non-negotiable):**

- **One InstancedMesh per galaxy.** ~12 InstancedMeshes total. Each holds ~50-500 instances. Total draw calls: ~12 + overlays. Cheap.
- **One texture atlas per galaxy.** All logos for nodes in that galaxy packed into one 2048×2048 PNG generated client-side from cached blobs. Per-instance UV offset selects the right logo. No per-instance texture switching → no draw call breaks.
- **Update via `instanceMatrix.setMatrixAt(i, m)` + `needsUpdate = true`.** Never re-create the InstancedMesh; mutate its matrices.
- **Raycasting via `three-mesh-bvh`** for picking — built-in raycaster against 1000 instances is too slow. BVH precomputes spatial index.
- **Logo loading is async with placeholder.** Each node renders with a flat-color tile + first-letter glyph immediately; logo texture swaps in when blob is ready (no scene re-render).
- **`useFrame` budget: <2ms per frame.** No allocations, no array ops on emails — only camera/animation tweens.

---

## 7. Suggested Build Order

The vertical slices, in order, each ship a visible thing the owner can use:

### Phase 1 — Connect & See ("hello, your inbox is real")
- SvelteKit app skeleton + adapter-node + TS strict
- Google OAuth flow (testing-mode app, single test user)
- Refresh token in encrypted KV
- One server route that fetches the latest 50 emails via Gmail API
- A list page (no 3D yet) showing subjects
- **Vertical slice deliverable:** "I open the app, click Connect, see my 50 most-recent emails as a list."

### Phase 2 — Persistence & Sync ("the universe remembers")
- Dexie setup + schema
- Recent-30-days sync engine writing to Dexie
- Reactive UI driven by Dexie liveQuery
- Sync progress UI + resume-after-crash
- Server-side batch endpoint usage + rate-limit handling
- **Vertical slice deliverable:** "I close the tab, reopen — emails are still there. Background sync continues."

### Phase 3 — Brains ("the inbox understands itself")
- Web Worker with comlink
- Voyage embedding via server proxy, batched
- Int8 quantization + IndexedDB storage
- k-means clustering with seeded centroids
- Claude (Sonnet) cluster naming via Anthropic proxy
- Spend cap + prompt caching
- **Vertical slice deliverable:** "List view now groups emails into named clusters. I can see 'Stripe is mostly Finance, Slack is mostly Work'."

### Phase 4 — The Universe ("the metaphor renders")
- Threlte scene
- One InstancedMesh per cluster
- Polar layout within galaxy
- Node scale by email count
- Brandfetch + favicon + glyph fallback chain
- Logo atlas generation
- Camera controls + click picking
- **Vertical slice deliverable:** "I open the app, the galaxy is there. I can spin around it."

### Phase 5 — Triage ("the universe is actionable")
- Drawer overlay UI
- Per-node click → drawer opens with that node's thread list
- Subject + Claude summary (on-demand, Sonnet)
- Archive / Star / Read-toggle / Delete-with-confirm
- Optimistic updates + Gmail round-trip
- Animation when nodes change (shrink on archive, dim on read)
- **Vertical slice deliverable:** "I can clear my inbox from the 3D view. The universe responds in real time."

### Phase 6 — Backfill & Polish ("history fills in")
- Historical backfill (older than 30 days, streams in)
- Recluster checkpoint logic
- Spend dashboard / settings page
- Disconnect Gmail button
- Privacy disclosure UI
- Logo cache management
- Final perf pass (60fps with 1000+ nodes)
- **Vertical slice deliverable:** v1 done.

(Order can shift in roadmapping — Phase 4 might split into 4a Scene / 4b Layout / 4c Logos if granularity demands.)

---

## 8. Deployment Topology

```
Vercel (or any Node host)
├── adapter-vercel or adapter-node build
├── ENV:
│   ├── ANTHROPIC_API_KEY
│   ├── VOYAGE_API_KEY
│   ├── GOOGLE_OAUTH_CLIENT_ID
│   ├── GOOGLE_OAUTH_CLIENT_SECRET
│   ├── BRANDFETCH_API_KEY (optional, free tier may not need)
│   └── OAUTH_REDIRECT_URI (https://your-domain/auth/callback)
└── KV (Vercel KV / Upstash / SQLite file):
    └── { refreshToken: <encrypted>, accountEmail: "you@gmail.com" }

Browser
└── IndexedDB:
    ├── messages       (metadata)
    ├── embeddings     (int8 blobs)
    ├── clusters       (centroids + names)
    ├── companyNodes   (domain → emailCount, clusterId)
    ├── logos          (image blobs)
    └── syncState      (historyId, lastSync, status)
```

---

## 9. Open Questions (for phase planning)

- **Cluster naming UX:** does the user accept Claude's names verbatim, or pick from 3 suggestions? (Affects Sonnet call cost.)
- **Polar vs force-directed layout:** ship polar v1, measure user satisfaction, escalate?
- **Node geometry:** flat disc with logo decal, billboarded sphere, or low-poly icosahedron? Decal-on-disc is cheapest and most legible at distance.
- **What constitutes a "thread" in the cluster sense:** roll up entire threads to one embedding, or embed each message? Threads are more semantically coherent but lose useful per-message signal.
- **Deletion semantics:** "Delete to trash" in Gmail is reversible for 30 days. UI should signal that, not pretend it's permanent.

---

*Authored: 2026-05-16*
