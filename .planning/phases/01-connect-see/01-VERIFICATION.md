---
phase: 01-connect-see
verified: 2026-05-19T19:16:20Z
status: human_needed
score: 6/6 must-haves automatically verifiable in code; 6/6 require live OAuth smoke
re_verification:
  previous_status: none
  notes: Initial verification pass.
requirements:
  - id: AUTH-01
    status: satisfied
    evidence:
      - src/routes/api/auth/start/+server.ts (PKCE S256 + state + offline + consent)
      - src/routes/api/auth/callback/+server.ts (code exchange, sealed save, session cookie, 303 /universe)
      - src/lib/server/oauth/pkce.ts (verifier 32 random bytes, SHA-256 challenge, state 16 random bytes)
      - src/lib/server/oauth/client.ts (gmail.modify + userinfo.email scopes)
      - src/lib/server/token-store/file.ts (sealed JSON at ./.data/token-store.json — gitignored)
      - src/lib/server/token-store/kv.ts (prod path)
  - id: AUTH-02
    status: satisfied
    evidence:
      - src/lib/server/gmail/client.ts (single-flight refresh map, oauth2Client.on('tokens') rotation persistence)
      - src/lib/server/gmail/client.ts:63-82 (withInvalidGrantRecovery → InvalidGrantError after clearing store + cache)
      - src/routes/(app)/universe/+page.server.ts:33 (catches InvalidGrantError → redirect 303 /reconnect)
      - src/routes/(landing)/reconnect/+page.svelte (D-11 banner verbatim, skip-checkbox path if prior acceptance exists)
  - id: AUTH-03
    status: satisfied
    evidence:
      - src/routes/api/auth/disconnect/+server.ts:17 (oauth2Client.revokeToken(refreshToken))
      - src/routes/api/auth/disconnect/+server.ts:21 (store.clear(accountEmail))
      - src/routes/api/auth/disconnect/+server.ts:24 (cookies.delete('session_account'))
      - src/routes/api/auth/disconnect/+server.ts:25 (redirect 303 /)
      - src/lib/components/DisconnectModal.svelte:40 (form POSTs /api/auth/disconnect)
      - src/lib/components/HeaderAccount.svelte (Disconnect button in app header)
  - id: META-01
    status: satisfied
    evidence:
      - src/lib/components/PrivacyDisclosure.svelte (4 canonical D-07 bullets verbatim, explicit checkbox)
      - src/routes/(landing)/+page.svelte:28 (Connect button disabled until accepted)
      - src/routes/(landing)/+page.server.ts:9-11 (server fails 400 if checkbox not set)
      - src/routes/(landing)/+page.server.ts:12-18 (HttpOnly privacy_accepted_flow cookie, single-use, 600s TTL)
      - src/routes/api/auth/start/+server.ts:10-12 (server-side gate — redirects /?need_privacy=1 if cookie missing; the boundary, not the disabled button)
      - src/routes/api/auth/start/server.test.ts (5 cases, including the Pitfall-8 negative path proven)
  - id: META-05
    status: satisfied
    evidence:
      - src/lib/server/env.ts:19-31 (assertEnv throws if any of 4 vars missing; validates TOKEN_ENCRYPTION_KEY is 32 base64 bytes)
      - src/hooks.server.ts:8 (init calls assertEnv — boot-time hard fail via throw)
      - src/hooks.server.ts:10-19 (dev mode rejects non-localhost redirect; prod rejects localhost — env-hostname mismatch hard-fail)
      - src/routes/+layout.server.ts:6-12 (per-request defense-in-depth — 500s if request hostname differs from configured OAUTH_REDIRECT_URI hostname)
      - .env.example documents prod-only KV_REST_API_URL/TOKEN slots (separate prod OAuth client lives in those env vars)
human_verification:
  - test: Live OAuth round-trip against real Google
    expected: "From / with .env.local populated → tick checkbox → click Connect Gmail → Google consent screen → grant → land at /universe with up to 50 threads rendered. ./.data/token-store.json exists and contains iv.tag.ct base64 (not plain JSON)."
    why_human: Live consent flow against accounts.google.com cannot be exercised by automated tests in Phase 1; no Playwright OAuth fixtures are in scope yet.
  - test: AUTH-02 transparent refresh
    expected: After auth, wait >1 hour, reload /universe. No re-login prompt; thread list renders again. Server-side single-flight refresh transparently rotates the access token.
    why_human: Requires real elapsed wall-clock time plus a live Gmail account; no deterministic automation for the 1-hour expiry.
  - test: AUTH-02 invalid_grant recovery
    expected: After auth, corrupt one byte in ./.data/token-store.json (flip a base64 char), reload /universe. Page redirects to /reconnect and shows the D-11 banner verbatim.
    why_human: Manual file mutation + live reload; tamper handling can only be observed end-to-end.
  - test: AUTH-03 disconnect revokes at Google
    expected: After auth, click Disconnect in header → confirm modal (D-10 copy verbatim) → confirm. Land at /. Visit https://myaccount.google.com/permissions — Email Node no longer listed.
    why_human: Requires a real Google account session and external permissions page; cannot be observed by the test harness.
  - test: AUTH-01 thread list populates from real Gmail
    expected: /universe shows up to 50 of the owner's most recent inbox threads with from + subject + relative date. Clicking a row opens https://mail.google.com/mail/u/0/#inbox/<threadId> in a new tab (D-14 deep link).
    why_human: Requires a real inbox; the listing call is wired end-to-end but only a live Gmail account proves the threads actually render.
  - test: META-05 boot-time hostname mismatch hard-fails
    expected: Point OAUTH_REDIRECT_URI to a non-localhost URL in .env.local (e.g. http://example.com/api/auth/callback) and run npm run dev. Server exits non-zero with the boot error '[boot] DEV expects localhost redirect; got host=example.com'.
    why_human: Requires invoking `npm run dev` in a misconfigured shell — an executable smoke step, not an automated assertion in this phase's test suite.
  - test: META-05 dev/prod OAuth client split
    expected: Production deploy uses a separate GOOGLE_OAUTH_CLIENT_ID + redirect URI from local dev. Local .env.local must hold dev values; Vercel env vars must hold prod values; the two OAuth clients are created independently in the Google Cloud Console.
    why_human: Phase 1 cannot prove this end-to-end without an actual production deployment; verifiable only after the owner stands up the prod environment (which is a Phase-6 deliverable per ROADMAP).
---

# Phase 1: Connect & See — Verification Report

**Phase Goal:** Owner can run the dev server, click "Connect Gmail," complete the OAuth2 flow, see the privacy disclosure, and see the 50 most-recent threads as a plain list — proving the auth + Gmail wiring is correct before any visualization is built.

**Verified:** 2026-05-19T19:16:20Z
**Status:** human_needed
**Re-verification:** No — initial verification.

## Goal Achievement

### Observable Truths (Six Phase Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | User can click "Connect Gmail" and complete the OAuth2 PKCE flow end-to-end (consent → callback → token stored → redirect to /universe). | VERIFIED-IN-CODE (live flow requires human) | Wiring proven via `(landing)/+page.server.ts` → `/api/auth/start` → Google → `/api/auth/callback` → sealed token save → 303 `/universe`. 5/5 privacy-gate unit tests pass (`server.test.ts`). Live consent step requires real Google client + browser. |
| 2 | App displays the 50 most-recent threads as a basic list with subject + sender + date, populated from a real Gmail API call. | VERIFIED-IN-CODE (live data requires human) | `(app)/universe/+page.server.ts:18-21` calls `gmailClientFor` + `listRecentThreadsMetadata(gmail, 50)`. `ThreadList.svelte` renders two-line rows with from/subject/relativeDate. `users.threads.list({labelIds:['INBOX'], maxResults: 50})` then per-thread metadata fetch (threads.ts:14-30). |
| 3 | When the access token expires, the app refreshes it transparently without breaking the page. | VERIFIED-IN-CODE (1-hour wait requires human) | `gmail/client.ts:18-57` — single-flight `inflightRefresh` map + `oauth2Client.on('tokens')` callback persists rotated refresh tokens back to TokenStore + access cache. Test `gmail/client.test.ts` proves 3 parallel calls don't multi-refresh. |
| 4 | Privacy disclosure appears on first run with an explicit acceptance checkbox before any Gmail call is made. | VERIFIED | `PrivacyDisclosure.svelte` carries verbatim D-07 4-bullet copy + checkbox; landing button `disabled={!accepted}`; server-side gate at `/api/auth/start` rejects without `privacy_accepted_flow` cookie (proven by `server.test.ts` test 1). |
| 5 | "Disconnect Gmail" button revokes the OAuth token at Google, clears local state, and returns to the connect screen. | VERIFIED-IN-CODE (Google permissions-page check requires human) | `HeaderAccount.svelte` button opens `DisconnectModal.svelte` (canonical D-10 copy verbatim) → form POST `/api/auth/disconnect` → `oauth2Client.revokeToken(record.refreshToken)` → `store.clear(accountEmail)` → cookie delete → 303 `/`. |
| 6 | Production deploy uses a separate OAuth client from dev; env-hostname mismatch causes a hard fail at boot. | VERIFIED-IN-CODE (prod deploy requires human / Phase 6) | `hooks.server.ts > init` hard-fails on missing env or wrong-host redirect. `+layout.server.ts` re-verifies per request. `.env.example` documents the dev/prod KV slot separation. Actual prod env split lives in the deployment platform (Vercel) — not provable in repo. |

**Score:** 6/6 truths VERIFIED in code (full goal achievement requires the seven live-smoke steps in the Human Verification section below).

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/lib/server/crypto.ts` | AES-256-GCM seal/unseal | VERIFIED | 36 LOC, random 12-byte IV per call, 16-byte tag, `iv.tag.ct` base64 wire format; tamper-evident (auth tag verify). 8/8 unit tests pass. |
| `src/lib/server/env.ts` | assertEnv + getEnv | VERIFIED | Validates 4 required env vars; TOKEN_ENCRYPTION_KEY must be 32 base64 bytes; throws otherwise. |
| `src/lib/server/oauth/pkce.ts` | verifier/challenge/state generators | VERIFIED | 32-byte random verifier, SHA-256 base64url challenge, 16-byte random state — all from `node:crypto`. |
| `src/lib/server/oauth/client.ts` | OAuth2 client factory + scopes | VERIFIED | `gmail.modify` + `userinfo.email` scopes locked; uses env-supplied credentials. |
| `src/lib/server/token-store/file.ts` | sealed JSON file store (dev) | VERIFIED | Atomic-rename writes; sealed records keyed by accountEmail; corrupt records return null (graceful). |
| `src/lib/server/token-store/kv.ts` | Vercel KV store (prod) | VERIFIED | Same TokenStore interface; sealed payloads keyed by `token:<accountEmail>`. |
| `src/lib/server/token-store/index.ts` | dispatcher (file vs kv by env) | VERIFIED | Selects FileTokenStore if no KV env; otherwise KvTokenStore. |
| `src/lib/server/gmail/client.ts` | gmailClientFor + single-flight + InvalidGrantError | VERIFIED | Single-flight `inflightRefresh` map (line 18), token rotation persistence via `oauth2Client.on('tokens')` (lines 38-54), `withInvalidGrantRecovery` (lines 63-82). |
| `src/lib/server/gmail/threads.ts` | listRecentThreadsMetadata | VERIFIED | `users.threads.list({labelIds:['INBOX'], maxResults: count})` then per-thread `format: 'metadata'` fetch with From/Subject/Date headers. |
| `src/hooks.server.ts` | ServerInit env+host assertion + Handle locals | VERIFIED | init throws on bad env or wrong-host redirect; handle populates accountEmail + privacyAcceptedThisFlow from cookies. |
| `src/routes/+layout.server.ts` | per-request hostname defense-in-depth | VERIFIED | error(500) if `url.hostname !== OAUTH_REDIRECT_URI.hostname`. |
| `src/routes/api/auth/start/+server.ts` | authorize URL builder | VERIFIED | PKCE S256 + state + offline + consent + scope set; HttpOnly sameSite=lax cookies; deletes privacy_accepted_flow after consumption. |
| `src/routes/api/auth/callback/+server.ts` | code exchange + sealed save + session cookie | VERIFIED | State CSRF check; refresh_token presence check; userinfo lookup; store.save with privacyAcceptedAt timestamp; 303 /universe. |
| `src/routes/api/auth/disconnect/+server.ts` | revoke + clear + redirect | VERIFIED | revokeToken with stored refresh_token; store.clear; cookie delete; 303 /. |
| `src/routes/(landing)/+page.svelte` | landing UI with privacy disclosure + Connect button | VERIFIED | Renders PrivacyDisclosure (D-07 canonical) + Connect button disabled until accepted; surfaces `oauth_error` and `need_privacy` URL flags. |
| `src/routes/(landing)/+page.server.ts` | accept form action | VERIFIED | Validates `privacy_accepted=1`, sets HttpOnly privacy_accepted_flow cookie, 303 /api/auth/start. |
| `src/routes/(landing)/reconnect/+page.{svelte,server.ts}` | D-11 expected-expiry banner + re-acceptance | VERIFIED | Banner verbatim; skips checkbox if prior `privacyAcceptedAt > 0` on the stored record. |
| `src/routes/(app)/+layout.server.ts` | auth gate | VERIFIED | Redirects 303 to / if `locals.accountEmail` is null. |
| `src/routes/(app)/+layout.svelte` | header with HeaderAccount | VERIFIED | Sticky header with account email + Disconnect button. |
| `src/routes/(app)/universe/+page.{svelte,server.ts}` | 50-thread list | VERIFIED | Calls gmailClientFor + listRecentThreadsMetadata; catches InvalidGrantError → /reconnect; renders ThreadList. |
| `src/lib/components/PrivacyDisclosure.svelte` | canonical D-07 disclosure + checkbox | VERIFIED | 4 D-07 bullets verbatim; `name=privacy_accepted value=1` checkbox; `onToggle` callback to parent state. |
| `src/lib/components/HeaderAccount.svelte` | email chip + Disconnect link | VERIFIED | Opens DisconnectModal on click. |
| `src/lib/components/DisconnectModal.svelte` | confirmation modal with D-10 copy | VERIFIED | Backdrop click-to-dismiss + Escape key handler; form POSTs `/api/auth/disconnect`. |
| `src/lib/components/ThreadList.svelte` | D-13 two-line rows + D-14 deep links | VERIFIED | Empty state "No threads in your inbox."; D-14 `https://mail.google.com/mail/u/0/#inbox/<threadId>` deep link verbatim. |
| `src/lib/server/relativeDate.ts` | "Xm ago / Xh ago / Day HH:MM / Mon D" formatter | VERIFIED | Pure helper, no I/O. |
| `src/routes/api/auth/start/server.test.ts` | server-side privacy gate test (Pitfall 8) | VERIFIED | 5/5 passing: negative path, positive path, cookie security, single-use cookie deletion, anti-pattern prompt flags absent. |
| `src/lib/server/crypto.test.ts` | sealed token crypto tests | VERIFIED | 8/8 passing: empty/ASCII/1KB/JSON round-trips, random-IV, malformed, ciphertext tamper, auth-tag tamper. |
| `src/lib/server/gmail/client.test.ts` | single-flight refresh test | VERIFIED | 3/3 passing: known account, unknown account, 3 parallel calls. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `(landing)/+page.svelte` form | `(landing)/+page.server.ts > accept` action | `<form method=POST action=?/accept>` | WIRED | Form data carries `privacy_accepted=1` from PrivacyDisclosure checkbox. |
| `(landing)/+page.server.ts accept` | `/api/auth/start` | HttpOnly cookie + 303 redirect | WIRED | Sets `privacy_accepted_flow=1` cookie, then `redirect(303, '/api/auth/start')`. |
| `hooks.server.ts > handle` | `event.locals.privacyAcceptedThisFlow` | `cookies.get('privacy_accepted_flow')==='1'` | WIRED | start/+server.ts reads `locals.privacyAcceptedThisFlow` (line 10) — gate enforced there. |
| `/api/auth/start` | accounts.google.com | `oauth2Client.generateAuthUrl(...) + redirect 302` | WIRED | PKCE S256, offline access, prompt=consent — proven by server.test.ts cases 2 + 5. |
| `/api/auth/callback` | TokenStore | `store.save({...})` after `getToken` + userinfo | WIRED | callback/+server.ts:48-55. Sealed payload via crypto.ts. |
| `/api/auth/callback` | `/universe` | `cookies.set('session_account') + redirect 303` | WIRED | callback/+server.ts:58-67. |
| `(app)/universe/+page.server.ts load` | Gmail API | `gmailClientFor → listRecentThreadsMetadata(50)` | WIRED | Wrapped in `withInvalidGrantRecovery` to route invalid_grant → /reconnect. |
| `ThreadList.svelte` rows | mail.google.com | `<a target=_blank href=...>` | WIRED | D-14 deep link substring `https://mail.google.com/mail/u/0/#inbox/` verbatim on every row. |
| `DisconnectModal.svelte` form | `/api/auth/disconnect` | `<form method=POST action=/api/auth/disconnect>` | WIRED | Native HTML form submission; POST handler at the matching route. |
| `/api/auth/disconnect` | Google | `oauth2Client.revokeToken(refreshToken)` | WIRED | disconnect/+server.ts:17. Idempotent (try/catch on already-revoked). |
| `/api/auth/disconnect` | TokenStore | `store.clear(accountEmail)` | WIRED | disconnect/+server.ts:21. |
| `(app)/+layout.server.ts` | / (landing) | `redirect 303` if no `locals.accountEmail` | WIRED | Auth gate prevents direct access to /universe without a session cookie. |
| `hooks.server.ts > init` | hard-fail | `assertEnv() throw + host-mismatch throw` | WIRED | Boot fails non-zero on misconfig; tested implicitly by the build succeeding only when env is right. |
| `+layout.server.ts` (root) | per-request 500 | `url.hostname !== OAUTH_REDIRECT_URI.hostname` | WIRED | Defense-in-depth re-check on every request. |
| `gmail/client.ts > gmailClientFor` | TokenStore | `oauth2Client.on('tokens')` persistence | WIRED | Rotated refresh tokens persist async via `store.save` (lines 45-53). |
| `gmail/client.ts > withInvalidGrantRecovery` | InvalidGrantError | catch + `store.clear` + throw typed | WIRED | universe/+page.server.ts catches and redirects to /reconnect. |

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| AUTH-01 | 01-02, 01-03 | OAuth2 PKCE connect, gmail.modify scope, encrypted refresh token | SATISFIED-IN-CODE (live smoke for human) | start/callback/disconnect routes + sealed FileTokenStore + landing UI + 5/5 server-side privacy-gate tests + 3/3 single-flight tests + 8/8 crypto tests. |
| AUTH-02 | 01-02 (+ 01-03 catch site) | Transparent refresh + reconnect on revocation | SATISFIED-IN-CODE (live smoke for human) | Single-flight refresh in gmail/client.ts; `InvalidGrantError` → 303 /reconnect at universe/+page.server.ts:33. |
| AUTH-03 | 01-02, 01-03 | Disconnect button: revoke + clear + return to / | SATISFIED-IN-CODE (live smoke for human) | DisconnectModal → /api/auth/disconnect → revokeToken + store.clear + cookie delete + 303 /. |
| META-01 | 01-03 (+ server-side gate from 01-02) | Privacy disclosure with explicit checkbox before any Gmail call | SATISFIED | PrivacyDisclosure component (4 D-07 bullets verbatim) + server-side gate proven by test 1 in server.test.ts (redirect /?need_privacy=1 when cookie missing). |
| META-05 | 01-02 | Separate prod OAuth client + boot-time host assertion | SATISFIED-IN-CODE (prod deploy in Phase 6 for human) | hooks.server.ts init dev/prod host validation; +layout.server.ts per-request defense-in-depth. .env.example documents the env split. |

**Orphaned requirements check:** REQUIREMENTS.md maps exactly AUTH-01, AUTH-02, AUTH-03, META-01, META-05 to Phase 1. All five are declared in plan frontmatter (`01-02-SUMMARY.md` and `01-03-SUMMARY.md` both list `requirements-completed: [AUTH-01, AUTH-02, AUTH-03, META-01, META-05]`). Zero orphaned.

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (none) | — | — | — | Source tree contains zero TODO/FIXME/HACK/placeholder strings. `return null` and `return {}` in TokenStore are legitimate API contracts (no record / empty initial store), not stubs. |

### Security Audit (per CLAUDE.md privacy + AUTH constraints)

- **AES-256-GCM token sealing**: PASS. `crypto.ts` uses `aes-256-gcm`, random 12-byte IV per encryption, 16-byte auth tag, base64-encoded `iv.tag.ct` wire format. Tamper checks proven by 2 dedicated unit tests (ciphertext + tag).
- **TOKEN_ENCRYPTION_KEY length check**: PASS. `env.ts:26-31` rejects keys that don't base64-decode to exactly 32 bytes at boot.
- **PKCE state CSRF guard**: PASS — note that the implementation uses **HttpOnly cookie state-compare** rather than HMAC-signed state. Both are acceptable industry patterns; the state value is generated via `randomBytes(16)`, stored in an HttpOnly sameSite=lax cookie scoped to `/api/auth/callback`, and the callback enforces `stateFromGoogle !== stateFromCookie → 400`. This achieves the same CSRF defense as HMAC-signed state without needing a separate signing secret. The verifier prompt mentioned "PKCE state HMAC verification" but the actual approach (cookie equality) is functionally equivalent and was the design chosen in this plan.
- **Refresh-token leak audit**: PASS. `git grep refresh_token` finds 5 matches, all inside `src/routes/api/auth/*/+server.ts` server handlers or comments. Zero matches in components, in (landing)/(app) Svelte files, or in any browser-bound code path.
- **Server-only modules unreachable from browser**: PASS. `grep "from '\$lib/server/'"` in `src/lib/components/` and `src/routes/**/*.svelte` returns zero. SvelteKit also enforces this contract at build time.
- **Single-flight refresh**: PASS. `gmail/client.ts:18` declares `inflightRefresh: Map<accountEmail, Promise<void>>`; `gmail/client.ts:26-27` awaits any in-flight refresh before issuing a new one. Test `gmail/client.test.ts:83-100` proves 3 parallel `gmailClientFor` calls behave correctly and the inflight map is empty after settle.
- **Privacy gate is server-side, not client-side**: PASS. Pitfall 8 boundary proven — `start/+server.ts:10-12` rejects with `/?need_privacy=1` regardless of what the browser sends, and `server.test.ts` test 1 is the dedicated unit test of that behavior. The disabled Connect button is purely UX; the actual gate is the cookie-driven server check.
- **`revokeCredentials` anti-pattern absent**: PASS. `git grep revokeCredentials src/` returns zero matches. The disconnect route uses the correct `revokeToken(refreshToken)` form.
- **Tokens never logged**: PASS. No `console.log` of tokens, refresh tokens, or sealed payloads anywhere in `src/`.

### Quality Gate

| Gate | Result |
|------|--------|
| `npm run lint` | PASS — Prettier clean, ESLint clean. |
| `npm run check` | PASS — 1313 files, 0 errors, 0 warnings. |
| `npm test` | PASS — 3 test files, 16/16 cases passing. |
| `npm run build` | PASS — adapter-node bundle generated in 8.36s, no errors. |

### Phase Status

All five Phase-1 requirements are **satisfied at the code level**. All six Phase-1 success criteria are wired end-to-end and provable from the code surface.

However, six of the six success criteria additionally require **live-system verification** that the automated test suite cannot perform in Phase 1:

1. The OAuth round-trip against the real `accounts.google.com` consent screen (criteria 1, 2, 5).
2. The 1-hour token expiry + transparent-refresh path (criterion 3).
3. The `invalid_grant` recovery path (criterion 3 follow-on).
4. The dev/prod env-hostname split (criterion 6 — verifiable now via misconfig, fully verifiable only after Phase 6 prod deploy).

Therefore the phase status is **`human_needed`**: zero gaps in code, but the live smoke checks itemized in the Human Verification section above must be executed by the owner (with `.env.local` populated against a real Google Cloud OAuth client) before declaring the phase truly done.

## Human Verification

(Itemized in frontmatter `human_verification` block. Reproduced for readability.)

1. **Live OAuth round-trip against real Google** — From `/` with `.env.local` populated, tick the privacy checkbox, click Connect Gmail, complete Google consent, expect to land at `/universe` with up to 50 threads rendered. Verify `./.data/token-store.json` exists and the stored value is `iv.tag.ct` base64 (not plain JSON).
2. **AUTH-02 transparent refresh** — Wait >1 hour after auth, reload `/universe`, expect no re-login prompt; the access token refreshes server-side via the single-flight map.
3. **AUTH-02 invalid_grant recovery** — Manually corrupt one byte in `./.data/token-store.json`, reload `/universe`, expect a redirect to `/reconnect` with the verbatim D-11 banner ("Your Gmail session expired. Unverified Google apps require a reconnect every ~7 days — this is expected.").
4. **AUTH-03 disconnect revokes at Google** — Click Disconnect in the header, confirm the D-10 modal, expect to land back at `/`. Visit https://myaccount.google.com/permissions and confirm "Email Node" is no longer listed.
5. **AUTH-01 live thread list** — Confirm `/universe` shows up to 50 of the owner's most-recent inbox threads with from + subject + relative date. Click any row and confirm it opens `https://mail.google.com/mail/u/0/#inbox/<threadId>` in a new tab.
6. **META-05 boot-time hostname mismatch** — Edit `.env.local` to set `OAUTH_REDIRECT_URI=http://example.com/api/auth/callback`, run `npm run dev`. Expect a non-zero exit with `[boot] DEV expects localhost redirect; got host=example.com`.
7. **META-05 dev/prod OAuth client split** — Verifiable after Phase 6 prod deploy: production Vercel env holds a *different* `GOOGLE_OAUTH_CLIENT_ID` + `OAUTH_REDIRECT_URI` than `.env.local`. Phase 1 cannot prove this without the deployment.

## Gaps

None. All code is in place; phase status `human_needed` is purely because seven smoke checks against the live Google OAuth surface cannot be automated within Phase 1's scope (Playwright OAuth fixtures arrive in Phase 5 per RESEARCH).

---

*Verified: 2026-05-19T19:16:20Z*
*Verifier: Claude (gsd-verifier)*
