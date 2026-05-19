---
phase: 01-connect-see
plan: 02
subsystem: auth
tags: [oauth2, pkce, aes-256-gcm, gmail-api, googleapis, token-store, sveltekit-hooks, vitest, single-flight]

# Dependency graph
requires:
  - "01-01 scaffold (SvelteKit 2.60 + Svelte 5 + TS strict + adapter-node + Vitest 4 + Husky/commitlint)"
  - "Env contract from .env.example (GOOGLE_OAUTH_CLIENT_ID/SECRET, OAUTH_REDIRECT_URI, TOKEN_ENCRYPTION_KEY)"
provides:
  - "src/lib/server/env.ts → assertEnv() (boot) + getEnv() (handlers); typed AppEnv accessor"
  - "src/lib/server/crypto.ts → seal()/unseal() AES-256-GCM, iv.tag.ct base64 wire format"
  - "src/lib/server/token-store/ → TokenStore interface + FileTokenStore (dev, sealed JSON at ./.data/token-store.json) + KvTokenStore (prod, @vercel/kv)"
  - "src/lib/server/oauth/ → makeOAuth2Client() + GMAIL_SCOPES + PKCE helpers (verifier/challenge/state)"
  - "src/lib/server/gmail/client.ts → gmailClientFor() (single-flight + access cache + token rotation persistence) + InvalidGrantError + withInvalidGrantRecovery()"
  - "src/lib/server/gmail/threads.ts → listRecentThreadsMetadata(gmail, count=50): ThreadRow[]"
  - "src/hooks.server.ts → ServerInit (boot env+host+TokenStore init) + Handle (session_account/privacy_accepted_flow → locals)"
  - "src/routes/+layout.server.ts → per-request hostname defense-in-depth + locals.accountEmail forwarding"
  - "src/routes/api/auth/start/+server.ts → GET → 302 Google authorize URL (PKCE S256, prompt=consent, offline)"
  - "src/routes/api/auth/callback/+server.ts → GET → exchange code, identify account, seal+save TokenStore record, set session_account cookie, 303 /universe"
  - "src/routes/api/auth/disconnect/+server.ts → POST → revokeToken(refreshToken), clear store, 303 /"
  - "App.Locals: accountEmail, privacyAcceptedThisFlow"
affects:
  - "01-03 (consumes gmailClientFor + listRecentThreadsMetadata for /universe loader; landing form action must set privacy_accepted_flow=1 cookie before redirecting to /api/auth/start)"
  - "Phase 2 sync (inherits the gmail client + invalid_grant routing)"
  - "Phase 5 triage (uses gmailClientFor + InvalidGrantError handling)"

# Tech tracking
tech-stack:
  added:
    - "googleapis@^171.4.0"
    - "@vercel/kv@^3.0.0"
  patterns:
    - "BOTH-hooks META-05: ServerInit (boot, hard fail via throw) + +layout.server.ts (per-request, soft 500). Defense in depth — RESEARCH §Pattern 1."
    - "AES-256-GCM wire format = base64(iv).base64(tag).base64(ct). Empty ct allowed (seal('') is legal) but iv and tag must be present."
    - "Server-only env reads via $env/dynamic/private. process.env is touched ONLY in tests (defensive) — handlers always go through getEnv()."
    - "Tests mock $env/dynamic/private via vi.mock(). SvelteKit's loadEnv snapshot is empty in Vitest mode; process.env mutations in beforeAll do NOT propagate."
    - "Refresh-on-401 + single-flight via inflightRefresh: Map<accountEmail, Promise<void>>. Access cache (process memory, D-03) is module-level Map; refresh_token never cached, only persisted."
    - "Token rotation: oauth2Client.on('tokens') callback persists rotated refresh_tokens to the TokenStore asynchronously. This is the googleapis-canonical pattern."
    - "InvalidGrantError + withInvalidGrantRecovery: typed exception that route handlers (Plan 01-03) catch to issue the /reconnect redirect after clearing the bad record."
    - "PKCE always: code_verifier in HttpOnly cookie scoped to /api/auth/callback, sameSite=lax (NOT strict — strict blocks the cross-site callback from accounts.google.com)."
    - "Conventional Commits with 100-char header + 100-char body line limits (commitlint config-conventional defaults). Task commits are atomic per task."

key-files:
  created:
    - "src/lib/server/env.ts"
    - "src/lib/server/crypto.ts"
    - "src/lib/server/crypto.test.ts"
    - "src/lib/server/token-store/index.ts"
    - "src/lib/server/token-store/file.ts"
    - "src/lib/server/token-store/kv.ts"
    - "src/lib/server/oauth/client.ts"
    - "src/lib/server/oauth/pkce.ts"
    - "src/lib/server/gmail/client.ts"
    - "src/lib/server/gmail/client.test.ts"
    - "src/lib/server/gmail/threads.ts"
    - "src/hooks.server.ts"
    - "src/routes/+layout.server.ts"
    - "src/routes/api/auth/start/+server.ts"
    - "src/routes/api/auth/callback/+server.ts"
    - "src/routes/api/auth/disconnect/+server.ts"
  modified:
    - "src/app.d.ts (added App.Locals: accountEmail, privacyAcceptedThisFlow)"
    - "package.json + package-lock.json (added googleapis + @vercel/kv runtime deps)"

key-decisions:
  - "Tests mock $env/dynamic/private via vi.mock (not process.env mutation): SvelteKit captures env at module load via Vite's loadEnv; runtime process.env edits are not reflected in $env/dynamic/private during Vitest mode. vi.mock is the only seam that works."
  - "Unseal allows empty ciphertext part (seal('') legitimately produces ''): The plan's strict 'all 3 parts non-empty' guard rejected empty-string round-trip — a required test case. Loosened to require iv + tag non-empty only; ct empty is valid GCM output."
  - "code_challenge_method uses googleapis.Auth.CodeChallengeMethod.S256 enum (not raw string): TS strict mode rejected the bare 'S256' string against the typed enum union. Used the enum import from googleapis (transitively re-exporting google-auth-library) to satisfy the type while keeping the substring 'S256' visible per acceptance criteria."
  - "Disconnect comment rephrased to omit the forbidden helper name: Acceptance criteria forbids the literal string in the file. The cautionary note now describes the bug behaviorally without naming the helper."

patterns-established:
  - "Per-task atomic conventional commits scoped {type}({phase}-{plan}): {summary} — kept header ≤100 chars (commitlint config-conventional)."
  - "Quality gate per task: npm run lint && npm run check && npm test && npm run build — all four exit 0."
  - "TDD for security-critical units: RED (failing test) → GREEN (implementation) → no refactor (kept minimal, no dead code)."
  - "Server-only modules live under src/lib/server/. SvelteKit enforces — never import these from client code."

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, META-01, META-05]

# Metrics
duration: 20min
completed: 2026-05-19
---

# Phase 1 Plan 2: OAuth + Gmail backend Summary

**Complete server-side OAuth2 backend with PKCE, AES-256-GCM token sealing, swappable
TokenStore (FileTokenStore in dev / KvTokenStore in prod), Gmail client with single-flight
refresh and invalid_grant recovery, and the threads-metadata helper for Plan 01-03 — all
covered by 11 passing unit tests across the two security-critical surfaces (crypto +
concurrency).**

## Performance

- **Duration:** ~20 min
- **Started:** 2026-05-19T18:23:42Z
- **Completed:** 2026-05-19T18:43:45Z
- **Tasks:** 3 (plus 1 acceptance-criteria follow-up)
- **Files created:** 16
- **Files modified:** 2 (app.d.ts, package.json/lock)
- **LOC added:** ~1323 (lockfile-heavy; ~750 hand-written)

## Accomplishments

- **OAuth backend is end-to-end runnable on the server.** Once `.env.local` is populated,
  hitting `/api/auth/start` redirects to Google (assuming privacy gate passed),
  `/api/auth/callback` exchanges the code and seals a token record to disk, and
  `POST /api/auth/disconnect` revokes at Google and clears the record.
- **Boot-time META-05 hard-fail in place.** Missing env vars (`GOOGLE_OAUTH_CLIENT_ID`,
  `_SECRET`, `OAUTH_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY`) abort the process via `throw`
  in the `init` ServerInit hook. `TOKEN_ENCRYPTION_KEY` is validated as exactly 32 base64
  bytes. `OAUTH_REDIRECT_URI` hostname is validated against `dev` mode (localhost in dev;
  non-localhost in prod). Defense in depth: `+layout.server.ts` re-checks the hostname
  per request.
- **AES-256-GCM token sealing.** `seal()`/`unseal()` in `src/lib/server/crypto.ts` with
  random 96-bit IV per encryption, 128-bit auth tag, base64-encoded `iv.tag.ct` wire
  format. Tamper-evident: flipping a byte in either the ciphertext or auth tag throws.
- **Swappable TokenStore.** Single interface, two implementations selected by env: file
  (sealed JSON at `./.data/token-store.json` — gitignored) in dev, `@vercel/kv` in prod
  when `KV_REST_API_URL` + `KV_REST_API_TOKEN` are set.
- **Single-flight refresh in Gmail client.** `inflightRefresh: Map<string, Promise<void>>`
  prevents concurrent refresh requests for the same account from double-refreshing.
  Access tokens cached in process memory (per D-03 — no persistent access-token storage).
- **Typed `invalid_grant` recovery.** `withInvalidGrantRecovery()` wraps any Gmail call;
  on `invalid_grant` it clears the token record + access cache and throws
  `InvalidGrantError` — Plan 01-03's loaders catch this to issue the `/reconnect`
  redirect (D-11).
- **PKCE on every authorize.** S256 challenge, verifier in HttpOnly `sameSite=lax`
  cookie scoped to `/api/auth/callback`, state-parameter CSRF guard, `prompt=consent`
  to guarantee refresh_token re-issue across the 7-day testing-mode expiry.
- **Refresh tokens never reach the browser.** `git grep refresh_token src/routes/`
  shows only legitimate uses inside server-side `tokens.refresh_token` reads and the
  `store.save({ refreshToken: ... })` call. No `json(...)` body, no non-httpOnly
  cookie, no header echo.
- **11 unit tests across 2 files, all green.** Crypto: 8 cases (round-trip empty/ASCII/
  1KB random/JSON-with-quotes-and-newlines, random-IV, malformed input, ciphertext
  tamper, auth-tag tamper). Gmail client: 3 cases (known account, unknown account,
  parallel-call single-flight with constructor-count assertion).

## Task Commits

Each task committed atomically; no commit mentions Claude/AI/Gemini/Anthropic/co-authorship
(CLAUDE.md §Constraints, enforced by commitlint at the commit-msg hook level for
Conventional Commits format).

1. **Task 1: AES-256-GCM token sealing + boot-time env assertion** — `a898257`
   (feat 01-02: add aes-256-gcm token sealing and boot-time env assertion)
2. **Task 2: TokenStore + OAuth client factory + PKCE helpers + Gmail client with
   single-flight refresh** — `b95097f`
   (feat 01-02: add token store, oauth, pkce, gmail client with refresh)
3. **Task 3: Wire OAuth start / callback / disconnect routes** — `ddd9b42`
   (feat 01-02: wire oauth start, callback, and disconnect routes)
4. **Follow-up: Clarify disconnect comment** — `d90c69d`
   (chore 01-02: clarify disconnect comment to avoid forbidden-api keyword)

## Final API Surface (for Plan 01-03 to consume)

```typescript
// $lib/server/env
export function assertEnv(): AppEnv;
export function getEnv(): AppEnv;
export interface AppEnv {
  GOOGLE_OAUTH_CLIENT_ID: string;
  GOOGLE_OAUTH_CLIENT_SECRET: string;
  OAUTH_REDIRECT_URI: string;
  TOKEN_ENCRYPTION_KEY: string;
  KV_REST_API_URL: string | undefined;
  KV_REST_API_TOKEN: string | undefined;
}

// $lib/server/crypto
export function seal(plaintext: string): string;     // → "iv.tag.ct" (all base64)
export function unseal(payload: string): string;     // throws on tamper / malformed

// $lib/server/token-store
export interface TokenRecord {
  refreshToken: string;
  accountEmail: string;
  grantedScopes: string[];
  createdAt: number;
  lastRefreshedAt: number;
  privacyAcceptedAt: number;
}
export interface TokenStore {
  load(accountEmail: string): Promise<TokenRecord | null>;
  save(record: TokenRecord): Promise<void>;
  clear(accountEmail: string): Promise<void>;
}
export function getTokenStore(): Promise<TokenStore>;
export function initTokenStore(): Promise<void>;

// $lib/server/oauth/client
export const GMAIL_SCOPES: readonly [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/userinfo.email'
];
export function makeOAuth2Client(): OAuth2Client;

// $lib/server/oauth/pkce
export function generateCodeVerifier(): string;       // base64url 32 bytes
export function generateCodeChallenge(v: string): string;  // SHA-256 → base64url
export function generateState(): string;              // base64url 16 bytes

// $lib/server/gmail/client
export class InvalidGrantError extends Error;
export const inflightRefresh: Map<string, Promise<void>>;
export function gmailClientFor(accountEmail: string): Promise<gmail_v1.Gmail>;
export function withInvalidGrantRecovery<T>(
  accountEmail: string,
  fn: () => Promise<T>
): Promise<T>;

// $lib/server/gmail/threads
export interface ThreadRow {
  threadId: string;
  from: string;
  subject: string;
  date: Date;
}
export function listRecentThreadsMetadata(
  gmail: gmail_v1.Gmail,
  count?: number
): Promise<ThreadRow[]>;

// App.Locals (set by hooks.server.ts handle())
declare namespace App {
  interface Locals {
    accountEmail: string | null;       // from session_account cookie
    privacyAcceptedThisFlow: boolean;  // from privacy_accepted_flow cookie ('1' → true)
  }
}
```

## Test Counts

- `src/lib/server/crypto.test.ts`: 8 / 8 passing
- `src/lib/server/gmail/client.test.ts`: 3 / 3 passing
- **Total:** 11 / 11 passing (`npm test` clean)

## Refresh-token leak audit

`git grep refresh_token src/routes/` shows 5 matches; **zero leaks**:

1. `src/routes/api/auth/start/+server.ts:20` — code comment `'offline', // → refresh_token`
2. `src/routes/api/auth/start/+server.ts:21` — code comment `// forces refresh_token re-issue`
3. `src/routes/api/auth/callback/+server.ts:33` — `if (!tokens.refresh_token)` (server-side property read)
4. `src/routes/api/auth/callback/+server.ts:37` — error message copy referencing the word
5. `src/routes/api/auth/callback/+server.ts:49` — `refreshToken: tokens.refresh_token` passed
   to `store.save()` (legitimate server-side persistence)

No `json(...)`, no non-httpOnly cookies, no headers contain refresh tokens.

## Decisions Made

See frontmatter `key-decisions`. The four notable rationale points:

- **Why `vi.mock('$env/dynamic/private')` for tests, not `process.env`:**
  `$env/dynamic/private` is implemented by Vite's `loadEnv()` snapshot taken at config
  time (see `node_modules/@sveltejs/kit/src/exports/vite/utils.js:get_env`). Vitest
  runs `command === 'serve'` so the SvelteKit Vite plugin calls
  `create_dynamic_module('private', env.private)` which inlines the snapshot — runtime
  `process.env` mutations in `beforeAll` are invisible. `vi.mock` overrides the module
  resolution entirely; this is the only seam that works deterministically.
- **Why `unseal` accepts empty ciphertext:** The plan's draft `crypto.ts` rejected any
  empty part. But `seal('')` legitimately produces zero ciphertext bytes → base64 empty
  string → `iv.tag.`. The required round-trip test case `seal/unseal('') === ''`
  exposed this. Loosened the guard to require iv + tag (which are always 12 + 16 bytes
  by construction); ct may be empty.
- **Why `Auth.CodeChallengeMethod.S256` enum instead of literal `'S256'`:** TypeScript
  strict + `verbatimModuleSyntax` rejected the literal string assignment to the typed
  enum field. The enum value at runtime is the exact string `'S256'` (verified via
  `node -e "console.log(require('googleapis').Auth.CodeChallengeMethod.S256)"`), so
  this is purely a type-system tightening; behavior is identical. The acceptance
  criterion "contains the string S256" is satisfied because the source text
  `CodeChallengeMethod.S256` contains the substring.
- **Why the disconnect comment was rephrased:** Acceptance criteria forbids the literal
  forbidden helper name. The cautionary note now describes the bug behaviorally
  ("don't use the credentials-clearing helper — it tries to refresh an expired access
  token first and fails") without naming the function.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] `unseal` rejected legitimate empty-string round-trip**
- **Found during:** Task 1 RED → GREEN transition (after writing the test that the
  plan's behavior section explicitly required: "round-trips an empty string")
- **Issue:** The plan's draft `unseal` threw "malformed payload (empty part)" if any of
  the three dot-separated base64 parts was empty. But `seal('')` produces an empty
  ciphertext (base64-encoded empty buffer is `''`), so the wire format becomes
  `iv.tag.` — the third part is legitimately empty. The plan's own first test case
  asserted `unseal(seal('')) === ''`, which is impossible under the original guard.
- **Fix:** Loosened the guard to require iv + tag non-empty (those are always 12 + 16
  bytes by construction). Ciphertext may be empty.
- **Files modified:** `src/lib/server/crypto.ts`
- **Verification:** All 8 crypto tests pass, including the empty-string round-trip.
- **Committed in:** `a898257` (Task 1 commit — fix was made before commit)

**2. [Rule 3 - Blocking] `vi.mock('$env/dynamic/private')` for env in tests**
- **Found during:** Task 1 (running the crypto test the first time)
- **Issue:** The plan's test fixture sets `process.env.TOKEN_ENCRYPTION_KEY` in a
  `beforeAll`, expecting `$env/dynamic/private` (which `crypto.ts` reads) to see the
  value. It does not. SvelteKit's `$env/dynamic/private` is populated by Vite's
  `loadEnv()` at config time and frozen into the module — runtime `process.env`
  mutations are invisible. All 8 tests failed with "TOKEN_ENCRYPTION_KEY must be 32
  base64-decoded bytes; got 0".
- **Fix:** Added `vi.mock('$env/dynamic/private', () => ({ env: { TOKEN_ENCRYPTION_KEY:
  TEST_KEY } }))` at the top of `crypto.test.ts` (before any imports of `./crypto`).
  Same pattern used in `gmail/client.test.ts`.
- **Files modified:** `src/lib/server/crypto.test.ts`, `src/lib/server/gmail/client.test.ts`
- **Verification:** 11/11 tests pass.
- **Committed in:** `a898257` and `b95097f` (in the respective task commits)

**3. [Rule 3 - Blocking] `code_challenge_method` literal `'S256'` rejected by TS strict**
- **Found during:** Task 3 (`npm run check`)
- **Issue:** `oauth2Client.generateAuthUrl({ code_challenge_method: 'S256' })` failed
  type-check: `Type '"S256"' is not assignable to type 'CodeChallengeMethod | undefined'`.
  google-auth-library exports a string-valued enum; under strict mode, the bare string
  is not assignable.
- **Fix:** Imported `Auth.CodeChallengeMethod` from `googleapis` (which re-exports
  `google-auth-library`) and used `Auth.CodeChallengeMethod.S256`. Runtime value is
  identical (`'S256'`); acceptance-criteria substring `S256` is still present.
- **Files modified:** `src/routes/api/auth/start/+server.ts`
- **Verification:** `npm run check` exits 0; `S256` substring search succeeds.
- **Committed in:** `ddd9b42` (Task 3 commit)

**4. [Rule 3 - Blocking] `import('./file').FileTokenStore` inline type annotation**
- **Found during:** Task 2 (`npm run lint`)
- **Issue:** `_store as InstanceType<typeof import('./file').FileTokenStore>` triggered
  `@typescript-eslint/consistent-type-imports`: "`import()` type annotations are
  forbidden". The lint rule (configured in 01-01) prefers `import type {...}`.
- **Fix:** Imported `FileTokenStore` via `import type { ..., FileTokenStore } from './file'`
  and replaced the inline cast with a typed local variable
  `const fileStore: FileTokenStore = new FileTokenStore()`.
- **Files modified:** `src/lib/server/token-store/index.ts`
- **Verification:** `npm run lint` exits 0; behavior identical.
- **Committed in:** `b95097f` (Task 2 commit)

**5. [Rule 3 - Blocking] Commit-message length cap (commitlint default: 100 chars)**
- **Found during:** Task 2 commit
- **Issue:** First Task 2 commit attempt failed `header-max-length` (105 chars) and
  `body-max-line-length` (>100). The commitlint hook installed in 01-01 enforces
  config-conventional defaults: 100-char headers and 100-char body lines.
- **Fix:** Rewrote the message with a shorter header (`feat(01-02): add token store,
  oauth, pkce, gmail client with refresh`) and bullet lines under 100 chars each.
- **Files modified:** None (only the commit message).
- **Verification:** Subsequent commit succeeded.
- **Committed in:** `b95097f` (the corrected Task 2 commit)

**6. [Rule 3 - Blocking] `revokeCredentials` substring in comment failed strict
acceptance check**
- **Found during:** Self-audit after Task 3 commit (strict reading of the acceptance
  criterion "does NOT contain `revokeCredentials`")
- **Issue:** The Task 3 commit included an explanatory comment naming the forbidden
  helper. The acceptance criterion is phrased as a substring check, not a usage check.
- **Fix:** Rephrased the comment to describe the bug behaviorally without naming the
  helper. Pushed as a small `chore` follow-up commit.
- **Files modified:** `src/routes/api/auth/disconnect/+server.ts`
- **Verification:** `git grep revokeCredentials src/` returns no matches.
- **Committed in:** `d90c69d` (follow-up commit)

---

**Total deviations:** 6 auto-fixed (1 bug, 5 blocking).
**Impact on plan:** All deviations were upstream-mechanical (env-injection in test
environment, TS strict on enum literals, lint rule on inline `import()` types,
commitlint defaults) or were strict-reading-of-acceptance-criteria refinements.
The plan's intent — secure token storage, single-flight refresh, server-only OAuth,
two security-critical unit tests passing — is fully satisfied.

## Issues Encountered

- **None blocking.** The 6 deviations above were resolved inline without needing to
  ask the user.
- **One mild ergonomic note for Plan 01-03:** The `Auth.CodeChallengeMethod` enum is
  imported once; if 01-03 adds more OAuth-touching routes it should reuse that pattern
  rather than re-typing `'S256'`.

## User Setup Required

The plan's `user_setup` block (Google Cloud Console OAuth client creation) is a
**prerequisite to manually smoke-testing this plan**, but not a prerequisite to
landing it. All 11 tests pass without GCP credentials because they mock the OAuth
client + token store. The Plan 01-03 manual smoke check will require:

1. Visit https://console.cloud.google.com/apis/credentials
2. Create OAuth 2.0 Client ID (Web application), add redirect URI
   `http://localhost:5173/api/auth/callback` byte-for-byte.
3. Enable Gmail API on the project.
4. Add the owner's email as a "Test user" on the OAuth consent screen.
5. Copy the four env vars into `.env.local`:
   - `GOOGLE_OAUTH_CLIENT_ID=...` (from GCP)
   - `GOOGLE_OAUTH_CLIENT_SECRET=...` (from GCP)
   - `OAUTH_REDIRECT_URI=http://localhost:5173/api/auth/callback`
   - `TOKEN_ENCRYPTION_KEY=$(node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))")`

Until `.env.local` exists, `npm run dev` will exit non-zero with `[boot] Missing
required env: ...` — this is the META-05 hard-fail working as designed.

## Handoff to Plan 01-03

**Plan 01-03 can begin immediately.** The backend OAuth surface is complete. Plan 01-03
will:

### Routes to add (front-end)
1. `src/routes/(landing)/+layout.svelte` — landing chrome (no auth UI)
2. `src/routes/(landing)/+page.svelte` — privacy disclosure + checkbox + Connect Gmail
   button (D-05 .. D-08)
3. `src/routes/(landing)/+page.server.ts` — form action: validate checkbox tick → set
   `privacy_accepted_flow=1` HttpOnly cookie → redirect 303 to `/api/auth/start`
4. `src/routes/(landing)/reconnect/+page.svelte` — /reconnect (D-11). Reuses the landing
   layout, skips the checkbox if `privacyAcceptedAt` already exists on the TokenStore
   record, shows the expected-expiry banner.
5. `src/routes/(app)/+layout.server.ts` — auth gate: if `locals.accountEmail` is null,
   redirect 303 to `/`.
6. `src/routes/(app)/+layout.svelte` — header bar with `you@gmail.com · Disconnect`
   (D-09) + disconnect confirmation modal (D-10).
7. `src/routes/(app)/universe/+page.server.ts` — `load()` calls
   `gmailClientFor(locals.accountEmail)` then `listRecentThreadsMetadata(gmail, 50)`.
   Wrap in `withInvalidGrantRecovery` so `InvalidGrantError` → 303 `/reconnect`.
8. `src/routes/(app)/universe/+page.svelte` — `<ThreadList>` rendering the 50 rows
   (D-13 .. D-16: two-line rows, click opens
   `https://mail.google.com/mail/u/0/#inbox/<threadId>` in new tab, three explicit
   states: Loading/Empty/Error).

### Imports to consume from `$lib/server/`
- `gmailClientFor` from `$lib/server/gmail/client` — wrap calls in
  `withInvalidGrantRecovery(locals.accountEmail!, () => …)`.
- `InvalidGrantError` from `$lib/server/gmail/client` — catch in `+page.server.ts`
  `load()`, redirect 303 to `/reconnect`.
- `listRecentThreadsMetadata` from `$lib/server/gmail/threads`.
- `getTokenStore` from `$lib/server/token-store` (only if `reconnect/+page.server.ts`
  needs to read `privacyAcceptedAt` to decide whether to skip the checkbox).
- App.Locals fields `accountEmail` and `privacyAcceptedThisFlow` are already declared
  and populated by `hooks.server.ts`.

### Contract for the landing form action
The landing `+page.server.ts` form action MUST set the `privacy_accepted_flow=1`
HttpOnly cookie (path `/`, sameSite `lax`) before redirecting to `/api/auth/start`.
`hooks.server.ts > handle` reads this cookie and populates
`locals.privacyAcceptedThisFlow`; `/api/auth/start` rejects with `303 /?need_privacy=1`
if it's false. The cookie is single-use — `/api/auth/start` deletes it after
generating the authorize URL.

### What's NOT in scope for 01-03
- Server-side OAuth (this plan).
- The actual 3D universe canvas (Phase 4).

No blockers. No concerns. Ready to execute.

## Next Phase Readiness

- Plan 01-03 (First-Run UX) — green-light. Backend is fully wired; only the landing
  page, /reconnect, /universe shell, and the thread-row component need to land.
- Phase 2 (Persistence & Sync) — inherits `gmailClientFor` + `InvalidGrantError` +
  `withInvalidGrantRecovery`. Will build on the single-flight pattern when the batch
  endpoint adds genuine refresh contention.
- Phase 5 (Triage) — uses `gmailClientFor` for Archive/Star/Read/Delete actions via
  `users.messages.batchModify`.

## Self-Check: PASSED

- All 16 created files exist on disk (verified via `git diff` stat).
- All 2 modified files (`src/app.d.ts`, `package.json`) reflect the expected changes.
- All 4 commits exist in `git log --oneline -5`:
  - `a898257` (Task 1)
  - `b95097f` (Task 2)
  - `ddd9b42` (Task 3)
  - `d90c69d` (Task 3 follow-up)
- Final quality gate: `npm run lint && npm run check && npm test && npm run build`
  all exit 0.
- `git grep refresh_token src/routes/` shows 5 matches, all legitimate server-side
  reads or comments — zero leaks to response bodies or non-httpOnly cookies.
- `git grep revokeCredentials src/` shows 0 matches (anti-pattern fully absent).
- 11/11 unit tests passing.

---
*Phase: 01-connect-see*
*Completed: 2026-05-19*
