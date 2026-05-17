# Phase 1: Connect & See - Context

**Gathered:** 2026-05-16
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver OAuth2 + the minimum proof that the Gmail wiring is real. By phase end the owner can: clone the repo, run the dev server, see a privacy-disclosure landing page, click "Connect Gmail," complete the OAuth2 PKCE flow at Google, and land on a `/universe` route showing the 50 most-recent threads from a live Gmail API call. Disconnect works. Token refresh works. Revocation recovery (`/reconnect`) works. Production vs dev OAuth client separation is enforced at boot.

**Out of scope for this phase** (handled later): IndexedDB cache / sync (Phase 2), embeddings + clustering + summaries (Phase 3), Threlte canvas (Phase 4), drawer + triage + search (Phase 5), settings page + backfill (Phase 6).

</domain>

<decisions>
## Implementation Decisions

### Token storage

- **D-01:** Refresh token lives in a hybrid `TokenStore` interface — sealed JSON file in dev (gitignored, encrypted), managed KV (Vercel KV / Upstash) in prod. Implementations are swappable behind one interface so the call sites don't know which backend is active.
- **D-02:** Encryption key sourced from a dedicated `TOKEN_ENCRYPTION_KEY` env var (32-byte base64, generated once per environment). Asserted non-empty at boot alongside the META-05 hostname check. Cipher: AES-256-GCM via `node:crypto`. Plain `node:crypto`, no external lib.
- **D-03:** Access tokens are cached in process memory only — module-level `Map<accountEmail, { accessToken, expiresAt }>`. On miss or near-expiry, exchange the stored refresh token. No persistent access-token storage. Cold start does one extra exchange — acceptable for a single user.
- **D-04:** Stored record shape: `{ refreshToken, accountEmail, grantedScopes, createdAt, lastRefreshedAt, privacyAcceptedAt }`. `accountEmail` powers the header chip, `grantedScopes` lets the app fail loudly if Google changes scopes underneath us, `privacyAcceptedAt` ties the META-01 acceptance to the connected account.

### Privacy disclosure (META-01)

- **D-05:** Disclosure appears on the **pre-connect landing page**, same screen as the "Connect Gmail" button. User cannot click Connect until the acceptance checkbox is ticked. Earliest honest moment in the flow.
- **D-06:** Acceptance is persisted server-side as `privacyAcceptedAt` on the `TokenStore` record. Reconnecting (after disconnect) re-prompts because acceptance is tied to the token record, not the browser.
- **D-07:** Disclosure copy uses short plain-language bullets (4 lines). **Canonical wording:**
  ```
  Before you connect Gmail:

    • We send the subject and the first 200 characters of each email
      to Anthropic to cluster your inbox into topics.
    • Full email bodies stay on this device and are only sent to
      Anthropic when you click 'Summarize' on a thread.
    • Your full inbox cache lives in this browser's IndexedDB,
      not on our server.
    • Disconnecting Gmail wipes the cache and revokes the OAuth grant.
  ```
  Downstream UI work may tweak typography but the bullets are the contract.
- **D-08:** If the checkbox is not ticked, the Connect Gmail button is visibly disabled. No decline path, no degraded-mode entry. Acceptance is a precondition.

### Connect / Disconnect / Reconnect flow

- **D-09:** Connected-state header is a slim single-line bar: app title on the left, `you@gmail.com · Disconnect` on the right. Plain text/link, no avatar, no dropdown menu. The Phase 6 settings page will replace the right-hand cluster later.
- **D-10:** Disconnect button opens a confirmation modal. **Canonical modal copy:**
  ```
  Disconnect Gmail?

  This will:
    • Revoke the OAuth grant at Google
    • Clear the local inbox cache
    • Return to the Connect screen

      [ Cancel ]  [ Disconnect ]
  ```
  Note: in Phase 1 "clear the local inbox cache" is mostly aspirational (Dexie doesn't exist yet), but the copy stays accurate as Phase 2+ land.
- **D-11:** Revocation recovery path: when the Gmail proxy detects `invalid_grant` (PITFALLS G-02 / Google's testing-mode 7-day expiry, manual revocation, scope change), the server clears the bad `TokenStore` record and the client redirects to `/reconnect`. That page reuses the Connect landing layout **but** skips the privacy checkbox (`privacyAcceptedAt` already present in a prior record can short-circuit if the record was preserved; if cleared, accept once more) and shows a banner: "Your Gmail session expired. Unverified Google apps require a reconnect every ~7 days — this is expected." Re-running OAuth writes a fresh record.
- **D-12:** OAuth callback success → server saves token + sets session cookie + 302s straight to `/universe` (which in Phase 1 is the 50-thread list). No interim "you're connected!" screen, no toast. The list rendering IS the confirmation.

### 50-thread proof list

- **D-13:** Each row is two visual lines: line 1 = `Sender Display Name <email@domain>    relative-date`; line 2 = subject. **Canonical layout:**
  ```
  Stripe <noreply@stripe.com>            2h ago
  Your March receipt

  GitHub <noreply@github.com>            Mon 14:22
  [your-org] PR opened: refactor token store
  ```
  Snippet is NOT included — keeps this view honestly a wiring proof, not a reading surface.
- **D-14:** Row click opens the thread in Gmail in a new tab via `https://mail.google.com/mail/u/0/#inbox/<threadId>`. Same deep link Phase 5's READ-05 will reuse. Validates threadId plumbing for free.
- **D-15:** Lifespan: this list view is throwaway-but-also-fallback. Lives at `/universe` for Phase 1. When the Threlte canvas lands in Phase 4, `/universe` becomes the galaxy and the list survives at `/threads` (or equivalent) as a graceful fallback for: WebGL unavailable, AI toggle off (META-02), explicit "list mode." Implementation is plain Svelte components — no virtualization, no fancy layout, no premature optimization.
- **D-16:** Three explicit states (no silent spinners — aligns with the SYNC-05 hygiene that lands fully in Phase 2):
  - **Loading:** skeleton rows + "Loading recent threads…" copy
  - **Empty:** "No threads in your inbox." (Rare on a real Gmail; valid for fresh test accounts.)
  - **Error:** plain-language error message + Retry button. (Error log surface comes in Phase 2 via META-04.)

### Scaffold conventions (Plan 01-01)

- **D-17:** SvelteKit + Svelte 5 (runes: `$state`, `$derived`, `$effect`) + `@sveltejs/adapter-node` + TypeScript `strict: true, verbatimModuleSyntax: true`. ESLint flat config + `eslint-plugin-svelte` + `typescript-eslint`. Prettier + `prettier-plugin-svelte`. Husky + lint-staged + commitlint (conventional commits). Vitest scaffolded but no tests yet — first test lands when Phase 2 starts.
- **D-18:** Route layout: `(landing)` route group for unauthenticated pages (landing + reconnect), `(app)` route group for authenticated pages (universe / threads). `+layout.server.ts` at root enforces the META-05 hostname assertion and resolves the `TokenStore` instance. Server routes under `src/routes/api/` (Gmail proxy stubs + `/api/auth/start` + `/api/auth/callback` + `/api/auth/disconnect`).
- **D-19:** Styling: plain CSS (or PostCSS, no Tailwind in Phase 1). Tailwind is a Phase 4+ conversation when the canvas + drawer start needing utility-first ergonomics. v1 phase 1 has ~3 pages; a custom-properties + scoped styles approach is enough.

### Claude's Discretion

- Exact file paths for routes within the chosen route-group layout.
- The `node:crypto` AES-GCM wrapper API (function names / module split).
- Visual polish of the disclosure copy (typography, spacing) provided the canonical bullets in D-07 remain intact.
- Skeleton row count + animation for the loading state.
- Whether `accountEmail` is shown truncated or full in the header on narrow viewports (no mobile design target, but desktop window resize is fine to handle pragmatically).
- Whether the OAuth start route uses Google's web-server flow with `prompt=select_account` (handy for testing) or `prompt=consent` (forces refresh-token re-issue) — pick the one that minimizes accidental refresh-token loss given STACK.md §4's testing-mode caveat.

### Folded Todos

None — `gsd-tools todo match-phase 1` returned zero matches.

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Project intent + locked stack

- `.planning/PROJECT.md` — Vision, constraints, Key Decisions table (stack locked: SvelteKit + Threlte + Gmail + Claude), git-hygiene rules.
- `.planning/REQUIREMENTS.md` §Authentication, §Privacy & Polish — REQ-IDs **AUTH-01, AUTH-02, AUTH-03, META-01, META-05** are the acceptance contract for this phase.
- `.planning/ROADMAP.md` §"Phase 1: Connect & See" — Goal, success criteria (6 items), and the three plans this phase splits into (01-01 scaffold, 01-02 OAuth routes, 01-03 first-run UX).
- `CLAUDE.md` §Project, §Constraints, §Technology Stack — Same stack rules expressed for in-repo readers; `CLAUDE.md` §"Technology Stack" item 4 (OAuth 2.0 Flow) is the authoritative cheat-sheet on PKCE + dev/prod client split.

### Architecture context

- `.planning/research/ARCHITECTURE.md` §"Server-side proxy pattern" (lines ~30-90) — Auth module boundary, server-routes-own-secrets rule, OAuth flow narrative, env-var inventory (`ANTHROPIC_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `BRANDFETCH_API_KEY`, `OAUTH_REDIRECT_URI`).
- `.planning/research/ARCHITECTURE.md` §"Phase 1 — Connect & See" (around line 281) — Skeleton + OAuth + encrypted KV summary that the roadmap was built from.
- `.planning/research/STACK.md` §3 "Gmail API Client" — Confirms `googleapis` 140+, `gmail.modify` scope, server-only token storage.
- `.planning/research/STACK.md` §4 "OAuth 2.0 Flow" — Hand-rolled OAuth2 over Auth.js, two clients (dev + prod), `prompt`/testing-mode caveats, the 7-day refresh-token expiry note.
- `.planning/research/STACK.md` §11 "Deployment + Secrets" — Env var inventory, Vercel KV pattern for prod refresh-token storage, one-OAuth-client-per-env rule.

### Pitfalls that shape this phase

- `.planning/research/PITFALLS.md` §G-02 (Refresh token 7-day expiry in testing mode) — Drives D-11 reconnect flow.
- `.planning/research/PITFALLS.md` §G-03 — Scope and verification posture (`gmail.modify`, Testing-mode).
- `.planning/research/PITFALLS.md` §A-01 (Refresh token client-side) — Non-negotiable: refresh tokens never reach the browser. Drives D-01 and D-03.
- `.planning/research/PITFALLS.md` §A-02 (Localhost callback shared with prod) — Drives the dev/prod OAuth client split (META-05 + D-18).
- `.planning/research/PITFALLS.md` §A-03 — Implicit-flow / browser-secret antipatterns to avoid.
- `.planning/research/PITFALLS.md` §C-03 — Privacy disclosure as an explicit checkbox (drives D-05 to D-08).
- `.planning/research/PITFALLS.md` §P-01, P-02, P-03 — Cache-encryption / disk-leak surfaces (informs D-02 even though Dexie cache lands in Phase 2).
- `.planning/research/PITFALLS.md` §I-01, U-03 — Production deploy with dev OAuth client (drives the boot-time hostname assertion in D-18 / META-05).
- `.planning/research/PITFALLS.md` §"Phase 1 — Connect & See" rollup (around line 304) — Full pitfall list for this phase in one place.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets

None — repo is greenfield. Only `CLAUDE.md` and `.planning/` exist at the time of this discussion.

### Established Patterns

None — Phase 1's Plan 01-01 establishes the scaffold (route groups, server routes, lint/format, TS strict). All conventions downstream phases inherit are decided here.

### Integration Points

- Phase 2 (Persistence & Sync) will add Dexie + sync state machine on top of the `/universe` page and the Gmail proxy client started here. The Gmail proxy in Plan 01-02 should be structured so Phase 2 can extend it with backoff + batch endpoints without re-architecting.
- Phase 2 will move the `/universe` route from the proof list to a sync-driven list, and Phase 4 will swap that for the Threlte canvas. The Phase 1 list survives at `/threads` per D-15.
- Phase 6's settings page (META-03) will replace the slim header's right-hand cluster (D-09) with a gear icon. Plan 01-03 should keep the disconnect button in a component (`<HeaderAccount>` or equivalent) so it can be repurposed.

</code_context>

<specifics>
## Specific Ideas

- The Connect landing should feel like a thesis statement, not a marketing page. "Your inbox, as a universe." + the four bullets + checkbox + button. Anything more is over-built for a single-user app where the owner already understands the product.
- Reconnect (D-11) should explicitly tell the owner *why* re-auth is needed every ~7 days — the testing-mode caveat is a recurring confusion otherwise.
- The 50-thread list is intentionally bland (D-13). The "wow" is supposed to happen in Phase 4 with the galaxy; if the list view tries to look polished it will undercut the metaphor's reveal.

</specifics>

<deferred>
## Deferred Ideas

- **Settings page UI** — Phase 6 (META-03). Includes the eventual gear-icon replacement for the slim-header right cluster, AI on/off toggle (META-02), spend dashboard, error-log export.
- **Account-mismatch detection on reconnect** — When a different `accountEmail` returns from the reconnect OAuth flow, should the app warn ("You connected `b@gmail.com`, previously you used `a@gmail.com` — continue and wipe cache?") rather than silently accept? Real edge case but not in the AUTH-* acceptance criteria. Revisit in Phase 6.
- **OAuth popup vs full-page redirect** — Current decision is full-page redirect (matches hand-rolled OAuth2 / standard SvelteKit pattern). Popup-window flow has UX advantages but adds postMessage plumbing. Defer to v1.1 if useful.
- **Test fixtures for the proof list** — MSW + recorded Gmail fixtures could exercise the list view's three states (D-16) deterministically. Test stack lands in Phase 2 per STACK.md §10; carry this idea forward.
- **Dev/prod CSP headers** — Hardening pass belongs with Phase 6's deploy validation. Not blocking Phase 1.
- **Pushing the OAuth app through Google verification** — Eliminates the 7-day refresh-token expiry. PITFALLS G-02 calls it a 4-6 week review and not worth it for a single-user app. Reassess if Email Node ever ships to anyone besides the owner.

</deferred>

---

*Phase: 01-connect-see*
*Context gathered: 2026-05-16*
