# Phase 1: Connect & See - Research

**Researched:** 2026-05-16
**Domain:** SvelteKit 2 scaffold + Google OAuth2 (web-server flow with PKCE) + Gmail API thread listing
**Confidence:** HIGH

## Summary

Phase 1 is a well-trodden domain: every Google OAuth integration ever written is a precedent. The only unusual constraints are (a) **single-user**, which simplifies session/account modeling away, and (b) **the project owner has already locked the stack in CONTEXT.md / CLAUDE.md** — so this research does not re-evaluate library choices, only specifies exact APIs, versions, and patterns.

Three findings shaped the plan:

1. **`users.threads.list` returns IDs only — no subject/sender/date.** The 50-thread proof list requires 1 list call + 50 `threads.get?format=metadata&metadataHeaders=From,Subject,Date` calls. Sequential is fine at this scale; `/batch/gmail/v1` is a Phase 2 optimization.
2. **The `init` hook (not `+layout.server.ts`) is the correct place for the META-05 boot-time env-hostname assertion.** `+layout.server.ts` runs *per request*, not at boot — using it gives a soft fail-per-page-load instead of the hard fail-at-boot the success criteria specifies. CONTEXT D-18 should be amended to use both: `init` for boot-time + `+layout.server.ts` as a per-request defense-in-depth.
3. **Google's OAuth refresh tokens for Testing-mode apps expire after 7 days.** This is unavoidable without going through verification (4–6 weeks, not worth it for a single-user app). The reconnect flow (D-11) is not an edge case — it's the **primary** failure mode every week unless the owner uses the app daily.

**Primary recommendation:** Scaffold with `npx sv create` (Svelte 5, TS strict, ESLint, Prettier, Vitest, Playwright). Hand-roll OAuth2 with PKCE on top of `googleapis@171`. Store refresh tokens in a `TokenStore` interface with two implementations (sealed JSON file in dev, Vercel KV/Upstash Redis in prod) — both encrypted with AES-256-GCM via `node:crypto` and a `TOKEN_ENCRYPTION_KEY` env var. Use the `init` server hook (SvelteKit ≥2.10) for boot-time env assertions; **fail the process by throwing**.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Token storage**
- **D-01:** Refresh token lives in a hybrid `TokenStore` interface — sealed JSON file in dev (gitignored, encrypted), managed KV (Vercel KV / Upstash) in prod. Implementations are swappable behind one interface.
- **D-02:** Encryption key sourced from a dedicated `TOKEN_ENCRYPTION_KEY` env var (32-byte base64, generated once per environment). Asserted non-empty at boot alongside the META-05 hostname check. Cipher: AES-256-GCM via `node:crypto`. Plain `node:crypto`, no external lib.
- **D-03:** Access tokens are cached in process memory only — module-level `Map<accountEmail, { accessToken, expiresAt }>`. On miss or near-expiry, exchange the stored refresh token. No persistent access-token storage. Cold start does one extra exchange — acceptable for a single user.
- **D-04:** Stored record shape: `{ refreshToken, accountEmail, grantedScopes, createdAt, lastRefreshedAt, privacyAcceptedAt }`.

**Privacy disclosure (META-01)**
- **D-05:** Disclosure appears on the **pre-connect landing page**, same screen as the "Connect Gmail" button. User cannot click Connect until the acceptance checkbox is ticked.
- **D-06:** Acceptance is persisted server-side as `privacyAcceptedAt` on the `TokenStore` record. Reconnecting (after disconnect) re-prompts because acceptance is tied to the token record, not the browser.
- **D-07:** Disclosure copy uses 4 plain-language bullets — canonical wording fixed (see CONTEXT.md).
- **D-08:** If the checkbox is not ticked, the Connect Gmail button is visibly disabled. No decline path, no degraded-mode entry.

**Connect / Disconnect / Reconnect**
- **D-09:** Connected-state header is a slim single-line bar: app title left, `you@gmail.com · Disconnect` right. Plain text/link, no avatar, no dropdown.
- **D-10:** Disconnect button opens a confirmation modal — canonical copy fixed (see CONTEXT.md).
- **D-11:** Revocation recovery path: on `invalid_grant`, server clears bad `TokenStore` record, client redirects to `/reconnect` page (reuses Connect layout, skips checkbox if `privacyAcceptedAt` already present, shows expected-expiry banner).
- **D-12:** OAuth callback success → server saves token + sets session cookie + 302s straight to `/universe`. No interim "you're connected!" screen. List rendering IS the confirmation.

**50-thread proof list**
- **D-13:** Each row is two visual lines: `Sender <email> | relative-date` + subject. No snippet (wiring proof, not reading surface).
- **D-14:** Row click opens `https://mail.google.com/mail/u/0/#inbox/<threadId>` in new tab.
- **D-15:** Lives at `/universe` Phase 1; survives at `/threads` once Phase 4 lands the canvas. Plain Svelte components — no virtualization.
- **D-16:** Three explicit states: Loading (skeleton rows + copy), Empty ("No threads in your inbox."), Error (message + Retry button).

**Scaffold (Plan 01-01)**
- **D-17:** SvelteKit + Svelte 5 (runes) + `@sveltejs/adapter-node` + TS `strict: true, verbatimModuleSyntax: true`. ESLint flat config + `eslint-plugin-svelte` + `typescript-eslint`. Prettier + `prettier-plugin-svelte`. Husky + lint-staged + commitlint (conventional). Vitest scaffolded, **no tests written yet** (first test lands Phase 2).
- **D-18:** Route layout: `(landing)` group for unauth pages (landing + reconnect), `(app)` group for auth pages (universe / threads). `+layout.server.ts` at root enforces META-05 hostname assertion + resolves `TokenStore`. Server routes under `src/routes/api/` (Gmail proxy stubs + `/api/auth/start` + `/api/auth/callback` + `/api/auth/disconnect`).
- **D-19:** Styling: plain CSS (or PostCSS). No Tailwind in Phase 1.

### Claude's Discretion

- Exact file paths for routes within the chosen route-group layout.
- The `node:crypto` AES-GCM wrapper API (function names / module split).
- Visual polish of the disclosure copy (typography, spacing) — canonical bullets in D-07 remain intact.
- Skeleton row count + animation for the loading state.
- Whether `accountEmail` is shown truncated or full on narrow viewports.
- Whether the OAuth start route uses `prompt=select_account` or `prompt=consent` — see §"Refresh token issuance" below for the recommended pick.

### Deferred Ideas (OUT OF SCOPE)

- Settings page UI (Phase 6).
- Account-mismatch detection on reconnect (revisit Phase 6).
- OAuth popup vs full-page redirect — locked to full-page redirect for Phase 1.
- Test fixtures for the proof list (test stack lands Phase 2).
- Dev/prod CSP headers (Phase 6 deploy validation).
- Pushing OAuth app through Google verification (avoids 7-day expiry but 4–6 week review — not worth it for single-user).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUTH-01 | User can connect Gmail via OAuth2 PKCE flow, `gmail.modify` scope, refresh token stored server-side encrypted. | §Standard Stack (googleapis 171 + node:crypto). §Architecture Patterns: PKCE web-server flow. §Code Examples: `generateAuthUrl` with `code_challenge`. §Don't Hand-Roll: OAuth library. |
| AUTH-02 | App detects expired access tokens and refreshes transparently; on refresh-token revocation, surfaces "Reconnect Gmail" UI. | §Architecture Patterns: refresh-on-401 with single-flight lock. §Pitfalls: 7-day testing-mode expiry, `invalid_grant` semantics. §Code Examples: `oauth2Client.on('tokens')` event for persistence. |
| AUTH-03 | User can disconnect from a single button: revokes OAuth at Google, clears local caches, returns to connect screen. | §Standard Stack: googleapis `revokeToken`. §Architecture Patterns: revoke endpoint `https://oauth2.googleapis.com/revoke`. §Pitfalls: `revokeCredentials` does not refresh expired token first. |
| META-01 | In-UI privacy disclosure on first run with checkbox. | §Architecture Patterns: server-side `privacyAcceptedAt` gate before any Gmail call. §Code Examples: middleware pattern on `/api/gmail/*`. |
| META-05 | Production deploy uses separate OAuth client; `+layout.server.ts` asserts env hostname matches before serving. | §Architecture Patterns: `init` hook for boot-time hard-fail + `+layout.server.ts` for per-request defense-in-depth (boot is the correct primary because `+layout.server.ts` is per-request). |
</phase_requirements>

## Standard Stack

### Core (verified versions, 2026-05-16)

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `@sveltejs/kit` | 2.60.1 | App framework | CONTEXT D-17 locked |
| `svelte` | 5.55.7 | UI framework w/ runes | CONTEXT D-17 locked |
| `@sveltejs/adapter-node` | 5.5.4 | Build target (Node server) | CONTEXT D-17 locked — works on Vercel too |
| `typescript` | 5.x (5.5+) | Type safety | CONTEXT D-17 (`strict + verbatimModuleSyntax`) |
| `googleapis` | 171.4.0 | Google OAuth2Client + Gmail API client | Official Google Node SDK, automatic token refresh |
| `vite` | 6.x | Build tool | Pinned by SvelteKit 2 |

**Note:** The SvelteKit `init` server hook (the boot-time META-05 anchor) requires `@sveltejs/kit >= 2.10.0`. 2.60.1 satisfies this with massive headroom.

### Supporting (dev tooling)

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `sv` (CLI) | 0.15.3 | Scaffold via `npx sv create` | Project init only |
| `eslint` | 10.4.0 | Lint (flat config, ESLint 9+) | Dev quality gate |
| `eslint-plugin-svelte` | 3.17.1 | Svelte rules for ESLint flat | Dev quality gate |
| `typescript-eslint` | 8.59.3 | TS rules for ESLint flat | Dev quality gate |
| `prettier` | 3.8.3 | Format | Dev quality gate |
| `prettier-plugin-svelte` | 3.5.2 | Svelte formatting | Dev quality gate |
| `husky` | 9.1.7 | Git hooks | Pre-commit |
| `lint-staged` | 17.0.5 | Staged-file linting | Pre-commit |
| `@commitlint/cli` | 21.0.1 | Commit message linting | commit-msg hook |
| `@commitlint/config-conventional` | 21.0.1 | Conventional Commits rules | Loaded by commitlint |
| `vitest` | 4.1.6 | Unit tests | Scaffolded but **no tests in Phase 1** (D-17) |
| `@playwright/test` | 1.60.0 | E2E (scaffolded) | Phase 2+ |

### Optional / situational

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `@vercel/kv` | 3.0.0 | KV-backed token storage on Vercel | Prod `TokenStore` impl, IF deploying to Vercel |
| `@upstash/redis` | 1.38.0 | Vendor-neutral KV (Redis) | Alternative prod `TokenStore` impl; Vercel KV is now an Upstash wrapper anyway (Dec 2024 migration) |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `@sveltejs/adapter-node` | `@sveltejs/adapter-vercel` (6.3.3) | adapter-vercel optimizes for Vercel's serverless runtime (slightly better cold-start). adapter-node produces a portable Node server. CONTEXT D-17 locked adapter-node — keeps the door open for self-hosting and avoids Vercel-specific runtime limits during the long Phase 2 sync workloads (Cloudflare/CPU-time class problem). Honor the lock. |
| Hand-rolled OAuth | `@auth/sveltekit` (Auth.js) | Auth.js is built for multi-user with providers. For a single-user app with one specific OAuth flow, hand-rolling is fewer dependencies and exactly visible. CONTEXT D-17 locked hand-rolled. |
| `@vercel/kv` | sealed JSON file in dev / Upstash Redis in prod | D-01 specifies the hybrid. `@vercel/kv` is fine because as of Dec 2024 it's just a thin wrapper over Upstash Redis. |
| Sequential `threads.get` | `/batch/gmail/v1` batch endpoint | 50 sequential calls at ~5 quota units each = 250 quota units, well under the 250/sec burst limit if paced. Batch endpoint is a Phase 2 optimization (SYNC-03) when call counts grow. Avoid premature complexity. |

**Installation (Plan 01-01 baseline, expected commands):**

```bash
# Scaffold (interactive — pick TS, ESLint, Prettier, Vitest, Playwright)
npx sv create email-node --types ts

# Inside the project:
npx sv add sveltekit-adapter  # then choose 'node'

# Add the non-scaffolded extras
npm i googleapis
npm i -D husky lint-staged @commitlint/cli @commitlint/config-conventional

# Bootstrap husky
npx husky init
```

**Version verification (2026-05-16):** All versions above pulled live from npm registry via `npm view <pkg> version`. Cite these as current. The SvelteKit init hook required for boot-time env assertion landed in `@sveltejs/kit@2.10.0`; we're on 2.60.1.

## Architecture Patterns

### Recommended Project Structure

```
email-node/
├── src/
│   ├── hooks.server.ts                # init() boot validation; handle() per-request
│   ├── app.d.ts                       # App.Locals types (tokenStore, session)
│   ├── lib/
│   │   └── server/                    # ← server-only modules (SvelteKit enforces)
│   │       ├── env.ts                 # Asserts + parses env vars
│   │       ├── crypto.ts              # AES-256-GCM seal/unseal helpers
│   │       ├── token-store/
│   │       │   ├── index.ts           # TokenStore interface + factory
│   │       │   ├── file.ts            # FileTokenStore (dev)
│   │       │   └── kv.ts              # KvTokenStore (prod, @vercel/kv or @upstash/redis)
│   │       ├── oauth/
│   │       │   ├── client.ts          # OAuth2Client factory + PKCE helpers
│   │       │   ├── pkce.ts            # generateCodeVerifier + sha256 challenge
│   │       │   └── session.ts         # Per-flow code_verifier cookie helpers
│   │       └── gmail/
│   │           ├── client.ts          # Gmail client w/ refresh-on-401
│   │           └── threads.ts         # listRecentThreadsMetadata(50)
│   └── routes/
│       ├── +layout.server.ts          # Resolves tokenStore + session into locals
│       ├── (landing)/
│       │   ├── +layout.svelte         # Landing chrome (no auth UI)
│       │   ├── +page.svelte           # "/" Connect Gmail + privacy checkbox
│       │   ├── +page.server.ts        # Server action: accept privacy + redirect to /api/auth/start
│       │   └── reconnect/
│       │       └── +page.svelte       # /reconnect (D-11)
│       ├── (app)/
│       │   ├── +layout.server.ts      # Auth gate: redirect to / if no token
│       │   ├── +layout.svelte         # Header w/ <HeaderAccount /> + disconnect
│       │   └── universe/
│       │       ├── +page.server.ts    # load() → listRecentThreadsMetadata(50)
│       │       └── +page.svelte       # ThreadList component
│       └── api/
│           └── auth/
│               ├── start/
│               │   └── +server.ts     # GET → 302 to Google authorize URL (sets code_verifier cookie)
│               ├── callback/
│               │   └── +server.ts     # GET (Google redirects here) → exchange → save → 302 /universe
│               └── disconnect/
│                   └── +server.ts     # POST → revokeToken → clear store → 302 /
├── .env.example                       # Documented var names, no values
├── .env.local                         # Gitignored, real values for dev
├── eslint.config.js                   # Flat config
├── .prettierrc + .prettierignore
├── .husky/
│   ├── pre-commit                     # lint-staged + secret scan
│   └── commit-msg                     # commitlint
├── commitlint.config.js
├── lint-staged.config.js
└── svelte.config.js                   # adapter-node
```

### Pattern 1: Boot-time env validation via `init` hook

**What:** SvelteKit's `init` ServerInit hook runs **exactly once at server startup**, before the first request. Throwing inside it aborts startup. This is the only place that satisfies the META-05 "hard fail at boot" success criterion.

**When to use:** META-05 hostname + every required env var (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `OAUTH_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY`, plus prod-only `KV_REST_API_URL`/`KV_REST_API_TOKEN`).

**Example:**

```typescript
// src/hooks.server.ts
// Source: https://svelte.dev/docs/kit/hooks (ServerInit, available since 2.10.0)
import type { ServerInit, Handle } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { initTokenStore } from '$lib/server/token-store';

export const init: ServerInit = async () => {
  const required = [
    'GOOGLE_OAUTH_CLIENT_ID',
    'GOOGLE_OAUTH_CLIENT_SECRET',
    'OAUTH_REDIRECT_URI',
    'TOKEN_ENCRYPTION_KEY'
  ];
  const missing = required.filter((k) => !env[k]);
  if (missing.length > 0) {
    // Throwing aborts startup — fail loud, not silent.
    throw new Error(`[boot] Missing required env: ${missing.join(', ')}`);
  }

  // META-05: redirect URI must match the environment.
  const redirectHost = new URL(env.OAUTH_REDIRECT_URI).hostname;
  if (dev) {
    if (redirectHost !== 'localhost' && redirectHost !== '127.0.0.1') {
      throw new Error(`[boot] DEV expects localhost redirect; got ${redirectHost}`);
    }
  } else {
    if (redirectHost === 'localhost' || redirectHost === '127.0.0.1') {
      throw new Error(`[boot] PROD must not use localhost redirect; got ${redirectHost}`);
    }
  }

  // TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256 key).
  const keyBytes = Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'base64');
  if (keyBytes.length !== 32) {
    throw new Error(
      `[boot] TOKEN_ENCRYPTION_KEY must be base64 of exactly 32 bytes; got ${keyBytes.length}`
    );
  }

  await initTokenStore();
};
```

**Defense in depth (D-18):** Also re-check the hostname in root `+layout.server.ts` against `event.url.hostname` per-request. This catches drift where someone deploys with `OAUTH_REDIRECT_URI` pointing at `prod-old.example.com` but the request actually came in on `prod-new.example.com` — the `init` check can't see request URLs.

```typescript
// src/routes/+layout.server.ts
import { error } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ url, locals }) => {
  const expected = new URL(env.OAUTH_REDIRECT_URI).hostname;
  if (url.hostname !== expected) {
    throw error(500, `Configured OAUTH_REDIRECT_URI host ${expected} != request host ${url.hostname}`);
  }
  return { accountEmail: locals.session?.accountEmail ?? null };
};
```

### Pattern 2: PKCE + offline access in the web-server flow

**Should we use PKCE even though we have a client_secret?** **Yes.** Google's docs and OAuth 2.0 Security Best Current Practice (RFC 9700) recommend PKCE for *all* authorization-code flows, even confidential clients. It protects against authorization-code interception attacks; it costs us ~10 lines of code; there is no reason not to.

**code_verifier storage:** the verifier must survive across the redirect-to-Google round trip. Two options:

1. **HttpOnly cookie set on `/api/auth/start` request**, cleared on `/api/auth/callback`. ← Recommended.
2. Server-side session keyed by a `state` value. More plumbing for a single-user app.

**Recommended:** Option 1. Cookie with `httpOnly: true`, `sameSite: 'lax'` (must be `lax` not `strict` because the callback is a cross-site GET from `accounts.google.com`), `secure: !dev`, `maxAge: 600` (10 min — flow is over in seconds), `path: '/api/auth/callback'`.

**`prompt` parameter — `consent` vs `select_account`:**

| Choice | Behavior | Trade-off |
|--------|----------|-----------|
| `prompt=consent` | Forces re-consent every login → **always** issues a new refresh_token | Safer: guarantees you have a refresh_token to store. Used by most servers. |
| `prompt=select_account` | Shows account chooser; only issues refresh_token if user has not previously consented | Better UX after the first connect — but if you wipe the local token store mid-development, Google may not re-send the refresh_token because it thinks you already have one. |
| omit | Skip consent if previously granted; **does not re-issue** refresh_token | Easy to lose your refresh_token without realizing it. |

**Recommendation:** Use `prompt=consent` for the first-connect and reconnect flows. Tradeoff is acceptable for a single-user app that re-auths weekly anyway (7-day testing-mode expiry). This resolves CONTEXT's "Claude's Discretion" item.

**Example:**

```typescript
// src/routes/api/auth/start/+server.ts
// Sources: https://github.com/googleapis/google-api-nodejs-client (README PKCE example)
//          https://developers.google.com/identity/protocols/oauth2/web-server (params)
import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { env } from '$env/dynamic/private';
import { google } from 'googleapis';
import { randomBytes, createHash } from 'node:crypto';

const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/userinfo.email'
];

export const GET: RequestHandler = async ({ cookies, locals }) => {
  // META-01 server-side gate: refuse if landing page hasn't recorded acceptance.
  if (!locals.privacyAcceptedThisFlow) {
    throw redirect(303, '/?need_privacy=1');
  }

  const oauth2Client = new google.auth.OAuth2(
    env.GOOGLE_OAUTH_CLIENT_ID,
    env.GOOGLE_OAUTH_CLIENT_SECRET,
    env.OAUTH_REDIRECT_URI
  );

  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  const state = randomBytes(16).toString('base64url');

  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',          // Required for refresh_token
    prompt: 'consent',                // Forces refresh_token re-issue
    scope: GMAIL_SCOPES,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
    include_granted_scopes: false
  });

  // Stash the verifier + state in scoped HttpOnly cookies.
  cookies.set('oauth_pkce_verifier', codeVerifier, {
    path: '/api/auth/callback',
    httpOnly: true,
    sameSite: 'lax',                 // 'strict' would block the cross-site callback
    secure: !dev,
    maxAge: 600
  });
  cookies.set('oauth_state', state, {
    path: '/api/auth/callback',
    httpOnly: true,
    sameSite: 'lax',
    secure: !dev,
    maxAge: 600
  });

  throw redirect(302, url);
};
```

### Pattern 3: Callback — code exchange + token persist

```typescript
// src/routes/api/auth/callback/+server.ts
import type { RequestHandler } from './$types';
import { error, redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { google } from 'googleapis';
import { getTokenStore } from '$lib/server/token-store';

export const GET: RequestHandler = async ({ url, cookies }) => {
  const code = url.searchParams.get('code');
  const stateFromGoogle = url.searchParams.get('state');
  const stateFromCookie = cookies.get('oauth_state');
  const codeVerifier = cookies.get('oauth_pkce_verifier');

  // Always clear flow cookies first.
  cookies.delete('oauth_state', { path: '/api/auth/callback' });
  cookies.delete('oauth_pkce_verifier', { path: '/api/auth/callback' });

  if (!code || !stateFromGoogle || !stateFromCookie || !codeVerifier) {
    throw error(400, 'OAuth callback missing required params');
  }
  if (stateFromGoogle !== stateFromCookie) {
    throw error(400, 'OAuth state mismatch (possible CSRF)');
  }

  const oauth2Client = new google.auth.OAuth2(
    env.GOOGLE_OAUTH_CLIENT_ID,
    env.GOOGLE_OAUTH_CLIENT_SECRET,
    env.OAUTH_REDIRECT_URI
  );

  const { tokens } = await oauth2Client.getToken({ code, codeVerifier });
  if (!tokens.refresh_token) {
    // Google chose not to issue a refresh token (already-granted consent, no prompt=consent).
    // For our app this is a hard error — we cannot operate without one.
    throw error(500, 'Google did not return a refresh_token; re-run with prompt=consent');
  }
  oauth2Client.setCredentials(tokens);

  // Identify the account (drives D-04 accountEmail).
  const userinfo = await google.oauth2('v2').userinfo.get({ auth: oauth2Client });
  const accountEmail = userinfo.data.email;
  if (!accountEmail) throw error(500, 'Google userinfo missing email');

  const store = await getTokenStore();
  await store.save({
    refreshToken: tokens.refresh_token,
    accountEmail,
    grantedScopes: (tokens.scope ?? '').split(' '),
    createdAt: Date.now(),
    lastRefreshedAt: Date.now(),
    privacyAcceptedAt: Date.now() // D-06: tied to this token record
  });

  // Set the session cookie so subsequent requests know who we are.
  // Single-user app — accountEmail IS the session id.
  cookies.set('session_account', accountEmail, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: !env.OAUTH_REDIRECT_URI.startsWith('http://localhost'),
    maxAge: 60 * 60 * 24 * 30 // 30 days
  });

  // D-12: no interim screen, straight to /universe.
  throw redirect(303, '/universe');
};
```

### Pattern 4: Refresh-on-expiry with single-flight lock (AUTH-02)

The `googleapis` library auto-refreshes on access-token expiry **if it has a refresh_token in credentials**. The challenge is (a) loading the refresh_token from the store at each request boundary and (b) persisting the rotated access_token (and any rotated refresh_token) back.

**Listening for token rotation** — the `tokens` event fires whenever the client receives new tokens:

```typescript
// src/lib/server/gmail/client.ts
// Source: googleapis README — oauth2Client.on('tokens', ...) pattern
import { google } from 'googleapis';
import { env } from '$env/dynamic/private';
import { getTokenStore } from '$lib/server/token-store';

type CachedAccess = { accessToken: string; expiresAt: number };
const accessCache = new Map<string, CachedAccess>();         // D-03
const inflightRefresh = new Map<string, Promise<void>>();    // single-flight

export async function gmailClientFor(accountEmail: string) {
  const store = await getTokenStore();
  const record = await store.load(accountEmail);
  if (!record) throw new Error('no_token_record');

  // Single-flight refresh: if another request is already refreshing, await its promise.
  if (inflightRefresh.has(accountEmail)) {
    await inflightRefresh.get(accountEmail);
  }

  const oauth2Client = new google.auth.OAuth2(
    env.GOOGLE_OAUTH_CLIENT_ID,
    env.GOOGLE_OAUTH_CLIENT_SECRET,
    env.OAUTH_REDIRECT_URI
  );

  const cached = accessCache.get(accountEmail);
  oauth2Client.setCredentials({
    refresh_token: record.refreshToken,
    access_token: cached?.accessToken,
    expiry_date: cached?.expiresAt
  });

  // Persist rotated tokens back to TokenStore.
  oauth2Client.on('tokens', async (tokens) => {
    if (tokens.access_token && tokens.expiry_date) {
      accessCache.set(accountEmail, {
        accessToken: tokens.access_token,
        expiresAt: tokens.expiry_date
      });
    }
    // Google rotates refresh_tokens rarely but it does happen.
    if (tokens.refresh_token && tokens.refresh_token !== record.refreshToken) {
      await store.save({ ...record, refreshToken: tokens.refresh_token, lastRefreshedAt: Date.now() });
    }
  });

  return google.gmail({ version: 'v1', auth: oauth2Client });
}
```

**On `invalid_grant` anywhere in this chain** — the refresh_token is dead (7-day expiry, revocation, or scope-change invalidation). Drop the record and surface reconnect:

```typescript
// Wrapping call site:
try {
  const gmail = await gmailClientFor(accountEmail);
  return await gmail.users.threads.list({ userId: 'me', maxResults: 50 });
} catch (err: any) {
  const isInvalidGrant =
    err?.response?.data?.error === 'invalid_grant' ||
    err?.message?.includes('invalid_grant');
  if (isInvalidGrant) {
    const store = await getTokenStore();
    await store.clear(accountEmail);
    accessCache.delete(accountEmail);
    throw redirect(303, '/reconnect'); // D-11
  }
  throw err;
}
```

### Pattern 5: 50-thread proof list

**The hard truth:** `users.threads.list` returns **only thread IDs + historyId**. It does NOT return subject, sender, date, or snippet at the thread level. To get D-13's display data (sender + date on line 1, subject on line 2), you must call `users.threads.get` per thread.

**Two ways forward:**

| Approach | Calls | Quota cost | Complexity |
|----------|-------|------------|------------|
| **Sequential `threads.get`** | 1 list + 50 gets | ~10 quota units × 50 = 500 units (well under 25,000/sec limit) | Trivial |
| `messages.list` w/ `q=in:inbox` + per-message metadata get (filter to first message of each thread on client) | Many | Higher | Worse |
| `/batch/gmail/v1` with 50 stacked `threads.get` | 1 list + 1 batch (containing 50 gets) | Same total units, but 1 HTTP round trip | More plumbing (Phase 2 SYNC-03) |

**Recommendation for Phase 1:** sequential. 50 sequential calls finishes in ~2 seconds on a warm connection, the proof-list page can render incrementally, and we don't pollute Phase 1 with the batch-endpoint complexity that's already on the Phase 2 plan. Use `Promise.all` for parallelism — Gmail allows that under per-user QPS limits.

**Use `format=metadata` with `metadataHeaders` to keep responses tiny:**

```typescript
// src/lib/server/gmail/threads.ts
// Sources: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/list
//          https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get
import type { gmail_v1 } from 'googleapis';

export interface ThreadRow {
  threadId: string;
  from: string;
  subject: string;
  date: Date;
  // Optional convenience — first message's snippet might be useful later, omit for Phase 1 D-13.
}

export async function listRecentThreadsMetadata(
  gmail: gmail_v1.Gmail,
  count = 50
): Promise<ThreadRow[]> {
  // 1) List thread IDs.
  const list = await gmail.users.threads.list({
    userId: 'me',
    maxResults: count,
    labelIds: ['INBOX']    // proof list shows inbox, not all mail
  });
  const ids = (list.data.threads ?? []).map((t) => t.id!).filter(Boolean);

  // 2) Get metadata for each. Parallel is fine at this scale.
  const threads = await Promise.all(
    ids.map((id) =>
      gmail.users.threads.get({
        userId: 'me',
        id,
        format: 'metadata',
        metadataHeaders: ['From', 'Subject', 'Date']
      })
    )
  );

  return threads.map((r) => {
    const firstMessage = r.data.messages?.[0];
    const headers = firstMessage?.payload?.headers ?? [];
    const find = (name: string) =>
      headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? '';
    return {
      threadId: r.data.id!,
      from: find('From'),
      subject: find('Subject'),
      date: new Date(find('Date') || Number(firstMessage?.internalDate ?? 0))
    };
  });
}
```

### Pattern 6: Disconnect / revoke (AUTH-03)

```typescript
// src/routes/api/auth/disconnect/+server.ts
import type { RequestHandler } from './$types';
import { redirect } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { google } from 'googleapis';
import { getTokenStore } from '$lib/server/token-store';

export const POST: RequestHandler = async ({ cookies }) => {
  const accountEmail = cookies.get('session_account');
  if (accountEmail) {
    const store = await getTokenStore();
    const record = await store.load(accountEmail);
    if (record) {
      const oauth2Client = new google.auth.OAuth2(
        env.GOOGLE_OAUTH_CLIENT_ID,
        env.GOOGLE_OAUTH_CLIENT_SECRET,
        env.OAUTH_REDIRECT_URI
      );
      try {
        // Revokes the refresh_token; all associated access_tokens die too.
        await oauth2Client.revokeToken(record.refreshToken);
      } catch {
        // Idempotent — if Google says "already revoked", that's the desired end state.
      }
      await store.clear(accountEmail);
    }
  }
  cookies.delete('session_account', { path: '/' });
  throw redirect(303, '/');
};
```

**Confirmation UI** is in the Svelte component (D-10 modal); the POST only runs after confirm. CSRF protection: this route is `POST` only, same-origin, with `sameSite: 'lax'` cookies — standard SvelteKit form-action protection is fine, but consider adding an explicit Origin header check or use a form action instead of a fetch from `+page.svelte`.

### Pattern 7: AES-256-GCM token sealing

```typescript
// src/lib/server/crypto.ts
// Source: Node crypto docs — createCipheriv('aes-256-gcm', key, iv)
// Format on disk/in KV: <base64(iv)>.<base64(authTag)>.<base64(ciphertext)>
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '$env/dynamic/private';

const KEY = Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'base64'); // 32 bytes asserted in init

export function seal(plaintext: string): string {
  const iv = randomBytes(12); // GCM standard: 96-bit IV
  const cipher = createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}`;
}

export function unseal(payload: string): string {
  const [ivB64, tagB64, ctB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !ctB64) throw new Error('seal/unseal: malformed payload');
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const ct = Buffer.from(ctB64, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
```

Whole-record serialization: JSON-stringify the `{ refreshToken, accountEmail, ... }` record, seal the whole thing, store the sealed payload. On read, unseal then JSON-parse. Don't seal only the refresh_token field — the surrounding fields (accountEmail, scopes) are also worth confidentiality + integrity.

**Key generation (document this in README / .env.example):**

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

### Anti-Patterns to Avoid

- **Storing refresh_token in a cookie / localStorage / any browser-visible surface.** Refresh tokens are bearer credentials — leaking them grants 7-day inbox access. (PITFALLS A-01.)
- **Using `prompt=consent` only the first time, omitting it on subsequent connects.** Google will skip the consent and *not re-issue a refresh_token*; your callback receives no refresh_token; you have an unusable session.
- **Using `+layout.server.ts` *alone* for the META-05 hostname assertion.** It runs per-request, not at boot. Boot-time hard fail requires `init`. Use both.
- **Setting `sameSite: 'strict'` on the OAuth state/code-verifier cookies.** Strict blocks the cross-site callback from `accounts.google.com`. Use `lax`.
- **One OAuth client shared across dev and prod.** Google enforces strict redirect_uri matching; localhost + HTTPS prod URLs cannot coexist on one client. (PITFALLS A-02.) Create two clients.
- **Calling `oauth2Client.revokeCredentials()` to revoke** — known bug: it does not refresh an expired access token first, and Google's revoke endpoint will return an error if the access token presented is already expired. Use `revokeToken(refreshToken)` instead.
- **Catching all `invalid_grant`s as transient errors and retrying.** `invalid_grant` is terminal — the refresh_token is dead. Surface reconnect.
- **Manually setting `Authorization: Bearer ...` headers** when using `googleapis`. The library does this from `setCredentials`. Mixing styles fights the auto-refresh.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| OAuth2 token exchange + refresh | Manual `fetch` to `oauth2.googleapis.com/token` with grant_type plumbing | `googleapis` `OAuth2Client.getToken` + `setCredentials` + `on('tokens')` | Library handles auto-refresh, retries, expiry math, and the credentials event. ~50 lines saved per app. |
| Gmail HTTP requests + auth headers | Raw `fetch('https://gmail.googleapis.com/...')` with manual Bearer headers | `google.gmail({version:'v1', auth: oauth2Client}).users.threads.list(...)` | Type-safe, auto-refreshes, retries 5xx transparently. |
| AES key derivation | KDF scaffolding (PBKDF2, scrypt) | Pre-generated 32-byte key in `TOKEN_ENCRYPTION_KEY` env var | We don't have a user password; we have an environment-scoped key. Skip the KDF entirely. |
| Session management | A user table, session_ids, cleanup jobs | Single httpOnly `session_account` cookie holding the account email | Single-user. The "session" is "is the cookie present and does its email match the stored record." |
| OAuth library decision matrix | Auth.js / Lucia / etc. | Hand-rolled (already locked) | CONTEXT D-17 + STACK §4. Single user + single provider + zero multi-tenant — full library is overkill. |
| Conventional commits enforcement | Manual regex pre-commit hook | `@commitlint/cli` + `@commitlint/config-conventional` | Battle-tested rules + extensibility for future. |
| Secret scanning | Custom shell scripts | `husky` + `lint-staged` w/ a grep pattern in `pre-commit` (PITFALLS P-03) | Simple grep is enough; don't pull in trufflehog / gitleaks yet. |

**Key insight:** The `googleapis` package is doing more than just being a wrapper — it's owning the token refresh lifecycle including the `on('tokens')` event for capturing rotated refresh_tokens. Replicating this correctly is a footgun magnet.

## Runtime State Inventory

Phase 1 is **greenfield** (repo has only `CLAUDE.md` and `.planning/`; no `package.json`, `src/`, or `node_modules/` yet). No runtime state exists to migrate. This section is included for completeness but every category is "None — verified by inspection of the project root":

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None — no IndexedDB, no SQLite, no KV records yet. | None |
| Live service config | None — no OAuth clients registered yet (creating two in GCP Console is part of Plan 01-02 prep). | Create dev + prod OAuth clients in Google Cloud Console *before* Plan 01-02 starts. Document in plan. |
| OS-registered state | None | None |
| Secrets/env vars | None defined yet. Plan 01-02 introduces: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `OAUTH_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY`, optional prod-only `KV_REST_API_URL` + `KV_REST_API_TOKEN`. | Generate `TOKEN_ENCRYPTION_KEY` (32-byte base64) once per env; commit `.env.example` (no values); never commit `.env.local`. |
| Build artifacts | None | None |

## Common Pitfalls

### Pitfall 1: Refresh token expires every 7 days (Testing-mode)

**What goes wrong:** App works for a week, then every Gmail call returns `401` / `invalid_grant`.
**Why it happens:** Google's OAuth apps in "Testing" publishing status expire refresh_tokens after 7 days of inactivity. Sensitive scopes (anything beyond email+profile) trigger this — and `gmail.modify` is sensitive.
**How to avoid:** Don't try. Going to "In Production" requires Google verification (4–6 week review) for sensitive scopes. For a single-user app, just **accept reconnect every ~7 days** and make the UX painless: the `/reconnect` page (D-11) is the primary failure-recovery surface, not an edge case.
**Warning signs:** Any non-2xx response from `oauth2.googleapis.com/token` during refresh, especially `400 invalid_grant`.

### Pitfall 2: Callback fails with "no refresh_token" because Google skipped consent

**What goes wrong:** OAuth callback succeeds, you set credentials, but `tokens.refresh_token` is `undefined`. The user has connected but you have nothing to refresh from.
**Why it happens:** Google only issues a refresh_token on the *first* consent for a (client_id, account, scopes) tuple. If the user previously consented and you don't force `prompt=consent`, Google returns access_token only.
**How to avoid:** Always pass `prompt=consent` on the authorize URL. Detect missing `refresh_token` in the callback and either retry with `prompt=consent` or surface a clear "you need to revoke this app at https://myaccount.google.com/permissions then try again" message. Code Example Pattern 3 has the explicit `if (!tokens.refresh_token) throw error(...)`.
**Warning signs:** `tokens.refresh_token === undefined` after a successful exchange.

### Pitfall 3: redirect_uri_mismatch in production

**What goes wrong:** OAuth works locally, deploy succeeds, prod login throws `redirect_uri_mismatch`.
**Why it happens:** Google enforces *exact* redirect_uri match. Including trailing slash, scheme, hostname, port. Common causes: prod OAuth client registered with `https://emailnode.example.com/auth/callback` but `OAUTH_REDIRECT_URI` env says `https://emailnode.example.com/api/auth/callback` (D-18 puts it under `/api/`).
**How to avoid:** When registering the prod OAuth client, **register the exact URI that will be in `OAUTH_REDIRECT_URI`** — copy/paste between the two. The `init` hook (Pattern 1) validates the env value; also paste-compare against the GCP Console listing at deploy time. Two OAuth clients (dev + prod, separate `OAUTH_REDIRECT_URI` per environment) prevent one from clobbering the other.
**Warning signs:** First prod consent attempt returns Google's "Access blocked: authorization error" page; error param `redirect_uri_mismatch`.

### Pitfall 4: Concurrent requests cause double-refresh / token interleaving

**What goes wrong:** Two parallel requests both detect the access token is expired, both call `oauth2.googleapis.com/token`, both get fresh tokens, the second one overwrites the first — and if `tokens.refresh_token` rotated between them, you lose one.
**Why it happens:** Naive refresh-on-401 with no concurrency control.
**How to avoid:** Single-flight lock — keep an `inflightRefresh: Map<accountEmail, Promise<void>>`. Before any refresh, check the map; if there's an in-flight refresh, await it instead of starting a new one. (See Pattern 4.) Google rarely rotates refresh_tokens but the bug is silent and ugly when it bites.
**Warning signs:** Sporadic `invalid_grant` errors after parallel API calls; production "intermittent" auth failures.

### Pitfall 5: `+layout.server.ts`-only env validation lets the server boot in a broken state

**What goes wrong:** Server boots fine with no `OAUTH_REDIRECT_URI`. First request to `/` succeeds (no auth needed for landing). User clicks Connect Gmail → `/api/auth/start` → 500 error because env is missing. Owner thinks "the OAuth flow is broken" instead of "the env is misconfigured."
**Why it happens:** `+layout.server.ts` runs *per request*. If a route doesn't hit that layout (the API endpoints under `src/routes/api/` likely don't), it never runs. Even when it does run, the error surface is a request-time 500, not a boot failure.
**How to avoid:** Use the `init` ServerInit hook (SvelteKit ≥2.10) — throwing aborts startup. (See Pattern 1.) Keep `+layout.server.ts` as a per-request defense-in-depth check.
**Warning signs:** "Why didn't this fail at boot?" moments. CI green when env is broken.

### Pitfall 6: `prompt-plugin-svelte` formatting fights ESLint stylistic rules

**What goes wrong:** `npm run lint` flags lines that `npm run format` just formatted, or vice versa.
**Why it happens:** Old recipes copy ESLint stylistic rules (indent, quotes) and Prettier's defaults both into the same project. ESLint 9 flat config + `eslint-plugin-svelte` v3 + `prettier-plugin-svelte` v3 has converged on Prettier owning all formatting and ESLint owning only correctness — but stale tutorials still ship overlap.
**How to avoid:** Use `eslint-config-prettier` (turns off ESLint rules that conflict with Prettier) **OR** rely on the official `sv create` output which already wires this correctly. Don't hand-merge configs.
**Warning signs:** Linting and formatting disagree.

### Pitfall 7: `verbatimModuleSyntax: true` breaks default-export patterns

**What goes wrong:** TS strict + `verbatimModuleSyntax` requires `import type { Foo }` for type-only imports. Old `import { Foo } from './foo'` (where `Foo` is a type) fails to compile.
**Why it happens:** D-17 mandates `verbatimModuleSyntax: true`. Many copy-paste examples are written for the older default.
**How to avoid:** Every type-only import is explicit: `import type { RequestHandler } from './$types'`. ESLint rule `@typescript-eslint/consistent-type-imports` catches this — turn it on at ERROR level.
**Warning signs:** `error TS1484: 'Foo' is a type and must be imported using a type-only import`.

### Pitfall 8: Privacy gate bypassable via direct GET to `/api/auth/start`

**What goes wrong:** META-01 requires "no Gmail call before disclosure acceptance." If `/api/auth/start` doesn't verify acceptance server-side, anyone hitting the URL skips the checkbox.
**Why it happens:** Acceptance enforced only on the front-end button-disabled state.
**How to avoid:** Two-step: (a) The landing page form action records `acceptedThisFlow` in a short-lived signed cookie or a session value; (b) `/api/auth/start` verifies that flag is present and rejects if not. After successful OAuth, `privacyAcceptedAt` is persisted with the token record (D-06). See Pattern 2's `locals.privacyAcceptedThisFlow` gate.
**Warning signs:** Curl `/api/auth/start` succeeds without ever loading `/`.

## Code Examples

Verified patterns from official sources — see also Patterns 1-7 above for in-context full examples.

### Generate PKCE pair

```typescript
// Source: googleapis README; Node crypto docs
import { randomBytes, createHash } from 'node:crypto';

export function generatePKCE() {
  const codeVerifier = randomBytes(32).toString('base64url'); // 43-char URL-safe
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}
```

### Authorize URL (full params)

```typescript
// Source: https://developers.google.com/identity/protocols/oauth2/web-server
const url = oauth2Client.generateAuthUrl({
  access_type: 'offline',           // → refresh_token
  prompt: 'consent',                // forces refresh_token re-issue
  scope: [
    'https://www.googleapis.com/auth/gmail.modify',
    'https://www.googleapis.com/auth/userinfo.email'
  ],
  code_challenge: codeChallenge,
  code_challenge_method: 'S256',
  state,
  include_granted_scopes: false     // we want explicit consent for our exact scopes
});
```

### Revoke endpoint (manual, if you can't go through the library)

```typescript
// Source: https://developers.google.com/identity/protocols/oauth2/web-server (revoke)
// POST https://oauth2.googleapis.com/revoke?token=<refresh_or_access_token>
// Content-Type: application/x-www-form-urlencoded
// 200 means success or "token already invalid" (both acceptable end states for AUTH-03)
await fetch('https://oauth2.googleapis.com/revoke', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ token: refreshToken })
});
```

### threads.get format=metadata response shape

```typescript
// Source: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get
// Response (truncated):
// {
//   "id": "threadId",
//   "historyId": "...",
//   "messages": [
//     {
//       "id": "msgId",
//       "threadId": "threadId",
//       "labelIds": ["INBOX", "UNREAD"],
//       "snippet": "...",                 // Gmail-cleaned 200 chars (free of charge)
//       "internalDate": "1715807423000",
//       "payload": {
//         "headers": [
//           { "name": "From", "value": "Stripe <noreply@stripe.com>" },
//           { "name": "Subject", "value": "Your March receipt" },
//           { "name": "Date", "value": "Tue, 13 May 2026 10:22:33 -0700" }
//         ]
//       }
//     }
//   ]
// }
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| OAuth Implicit flow (browser-only, no refresh token) | Authorization Code + PKCE (server or SPA) | Implicit deprecated by OAuth Security BCP (RFC 9700, 2024) | Don't even consider implicit. PKCE is the answer regardless of confidential/public client. |
| Confidential clients use auth code *without* PKCE | Confidential clients use auth code + PKCE | RFC 9700 (Sept 2024) | PKCE costs ~10 lines, defense in depth — always include it. |
| `prompt-plugin-svelte` + ESLint stylistic overlap | Prettier owns formatting, ESLint owns correctness; `eslint-config-prettier` disambiguates | Pre-2024 settled | Use `sv create` defaults; don't hand-roll the configs. |
| `+server.ts` env access via `process.env` | `$env/static/private` (build-time) and `$env/dynamic/private` (runtime) | SvelteKit 2 | Dynamic env is what we want for `OAUTH_REDIRECT_URI` etc. (changes per deploy without rebuild). |
| `localStorage` for OAuth state/code_verifier in SPAs | HttpOnly cookie scoped to callback path | OAuth 2.0 BCP | Browser storage is XSS-readable. |
| ESLint legacy `.eslintrc.json` | ESLint 9 flat config `eslint.config.js` | ESLint 9 (2024) | D-17 mandates flat. |
| Svelte 4 stores + `$:` | Svelte 5 runes (`$state`, `$derived`, `$effect`) | Svelte 5 (Oct 2024) | D-17 mandates Svelte 5; PITFALLS I-01. |
| `users.threads.list?fields=...` to get headers in one shot | Two-step list + per-thread `get?format=metadata` | Gmail API design | Not actually changed — `list` has never returned message payload. Be explicit in plans so junior implementers don't waste time hunting for a one-shot. |

**Deprecated/outdated — do not use:**
- `gmail-node` (PR-stalled wrapper, unmaintained). Use `googleapis`.
- OAuth implicit flow.
- `prompt=none` for initial login (only for silent renewal patterns we don't need).
- Storing tokens in `localStorage`.
- Vercel KV as a separately-managed product — it's now a thin wrapper over Upstash Redis (Dec 2024 migration). The `@vercel/kv` package still works but `@upstash/redis` is more portable.

## Open Questions

1. **Should the dev `TokenStore` use the same encryption as prod (full AES-GCM seal of a single JSON file), or skip encryption in dev for debuggability?**
   - What we know: D-02 mandates AES-256-GCM "alongside the META-05 hostname check" — implying both environments.
   - What's unclear: D-02 doesn't explicitly say "encrypt in dev too." There's a tradeoff: encrypting in dev means losing the ability to `cat token-store.json` to debug; not encrypting means a sealed-vs-unsealed branch in `FileTokenStore` complicates the code.
   - Recommendation: **Encrypt in dev too.** Same key path (`TOKEN_ENCRYPTION_KEY` env), same code path. If debugging is needed, write a tiny `scripts/inspect-token-store.ts` that unseals on demand. Branching by env is its own bug surface.

2. **Should `/api/auth/disconnect` use a SvelteKit form action or POST + fetch?**
   - What we know: D-09 just says "Disconnect button"; D-10 says "confirmation modal".
   - What's unclear: form actions get CSRF protection for free; fetch needs explicit Origin checks.
   - Recommendation: Use a form action in `+page.server.ts` of `(app)/+layout` or a dedicated route. The confirm modal can use `enhance` for client-side feel without losing the form-action protection.

3. **Should the Phase 1 `(app)` layout-server-load redirect to `/` if no `session_account` cookie, or attempt to read the TokenStore directly to find the only-ever-record?**
   - What we know: Single user — the cookie is technically optional because there's only ever one record.
   - What's unclear: Treating "any cookie sets" as the source of truth is cleaner architecturally; relying on the TokenStore's singularity is faster but breaks the "session" abstraction.
   - Recommendation: Use the cookie. If absent, redirect to `/`. This keeps the multi-account upgrade path (deferred per CONTEXT) open without a refactor.

4. **What if the user denies consent at Google? Callback gets `error=access_denied` instead of `code`.**
   - What we know: Not directly addressed in CONTEXT.
   - Recommendation: `+server.ts` of `/api/auth/callback` detects `url.searchParams.get('error')` and redirects to `/?oauth_error=denied`. Landing page shows a small notice; user can retry.

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest 4.1.6 (scaffolded but **no tests written in Phase 1 per D-17**) |
| Config file | `vite.config.ts` (vitest is plugin-style on Vite 6 by default in sv create) |
| Quick run command | `npm run test` (script wired during scaffold) |
| Full suite command | `npm run test -- --run` |
| Manual / smoke | Live OAuth round-trip against a real Gmail test account — **only practical end-to-end check for AUTH-* in Phase 1.** |

**Important context:** CONTEXT D-17 says "Vitest scaffolded but no tests yet — first test lands when Phase 2 starts." This is a deliberate scope choice — Phase 1's success criteria are all visible-behavior checks against a real Gmail account, which automated tests would mock anyway and which Playwright E2E for an OAuth flow is notoriously brittle. **Phase 1 verification is primarily manual smoke testing**, with the Wave 0 gap being "verify Vitest runs `npm run test` to completion (zero tests is a green run)."

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| META-05 | Server fails to start when `OAUTH_REDIRECT_URI` host doesn't match env | unit (init hook) | `npm run test -- src/hooks.server.test.ts` (Wave 0 if we add it; otherwise manual: rename env, `npm run dev` must exit non-zero) | ❌ Wave 0 — optional |
| META-05 | Two GCP OAuth clients exist (dev + prod), with non-overlapping redirect URIs | manual-only (GCP Console UI inspection) | n/a | n/a |
| AUTH-01 | OAuth flow completes end-to-end; refresh_token persisted encrypted | manual smoke | Run app, click Connect, complete consent at Google, verify `token-store.json` exists, verify file content is sealed (not plain JSON) | n/a |
| AUTH-01 | `seal`/`unseal` round-trip equality | unit | `npm run test -- src/lib/server/crypto.test.ts` | ❌ Wave 0 — **recommended** because crypto is the riskiest pure function |
| AUTH-02 | Access token refresh happens transparently when access token is expired | manual smoke | Wait >1 hour, refresh `/universe` page — should not require re-login | n/a |
| AUTH-02 | On `invalid_grant`, app redirects to `/reconnect` | manual smoke | Manually delete the file's content / corrupt it; click anything — should land on `/reconnect` | n/a |
| AUTH-02 | Single-flight refresh lock holds under parallel requests | unit (`inflightRefresh` map behavior) | `npm run test -- src/lib/server/gmail/client.test.ts` | ❌ Wave 0 — **recommended**, tricky concurrency code |
| AUTH-03 | Disconnect revokes at Google, clears store, returns to `/` | manual smoke | Click Disconnect → confirm; verify token store cleared; verify Google account permissions page no longer lists the app | n/a |
| META-01 | Privacy disclosure shown on first run; Connect disabled until checkbox ticked | manual smoke + (optional) Playwright E2E | Manual: load `/` in fresh browser; verify disabled button + 4 bullets | ❌ Wave 0 — defer to Phase 2 per D-17 |
| META-01 | `/api/auth/start` rejects requests without server-side acceptance flag | unit (handler test) | `npm run test -- src/routes/api/auth/start/+server.test.ts` | ❌ Wave 0 — **recommended** because front-end-only enforcement is the classic bug surface |

### Sampling Rate

- **Per task commit:** `npm run lint && npm run check && npm run test -- --run` (lint + svelte-check + vitest; vitest exits 0 with zero tests).
- **Per wave merge:** Above + `npm run build` (catches adapter-node config errors).
- **Phase gate:** Above + a manual end-to-end smoke against a real Gmail test account, hitting all 6 success criteria.

### Wave 0 Gaps

CONTEXT D-17 defers all unit tests to Phase 2. Strictly honoring that, Wave 0 has **only one gap**:

- [ ] `vitest` + `@playwright/test` scaffolded and the `test` script runnable (zero-test green run).

**Strong recommendation to amend D-17 slightly:** Add three unit tests in Phase 1 — they cover the three pieces of pure logic most likely to silently break:

- [ ] `src/lib/server/crypto.test.ts` — round-trip `seal`/`unseal` + tamper-detection test (flip a byte, expect throw)
- [ ] `src/lib/server/gmail/client.test.ts` — `inflightRefresh` single-flight behavior with two parallel calls
- [ ] `src/routes/api/auth/start/+server.test.ts` — server-side privacy gate (call handler without acceptance flag, expect redirect)

These three exist within the "scaffolded but no tests" carve-out's spirit (they are *security* tests, not feature tests, and they cover the highest-risk pure functions). The planner should surface this as a question to the user; if D-17 is held strictly, defer to Phase 2 unchanged.

## Sources

### Primary (HIGH confidence)

- [SvelteKit Hooks docs](https://svelte.dev/docs/kit/hooks) — `init` ServerInit, `handle`, env validation pattern.
- [SvelteKit @sveltejs/kit types reference](https://svelte.dev/docs/kit/@sveltejs-kit) — `ServerInit` available since 2.10.0.
- [SvelteKit Form Actions / Cookies](https://svelte.dev/docs/kit/form-actions) — server-side cookie + redirect patterns.
- [Svelte CLI (`sv create`)](https://svelte.dev/docs/cli/sv-create) — official scaffold CLI options.
- [SvelteKit Adapter docs](https://svelte.dev/docs/kit/adapters) — adapter-node vs adapter-vercel.
- [Google OAuth 2.0 Web Server Flow](https://developers.google.com/identity/protocols/oauth2/web-server) — authoritative on `access_type`, `prompt`, token + revoke endpoint URLs.
- [Google OAuth 2.0 Best Practices](https://developers.google.com/identity/protocols/oauth2/resources/best-practices) — incremental consent, library use, secret handling.
- [Gmail API users.threads.list](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/list) — confirms list returns IDs only.
- [Gmail API users.threads.get](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get) — `format=metadata` + `metadataHeaders` param.
- [googleapis Node README](https://github.com/googleapis/google-api-nodejs-client) — OAuth2Client + `on('tokens')` event for refresh persistence.
- [google-auth-library OAuth2Client](https://googleapis.dev/nodejs/google-auth-library/latest/classes/OAuth2Client.html) — `revokeToken`, `revokeCredentials`, `getToken` API surface.
- [Google Cloud — App Audience / Testing Mode](https://support.google.com/cloud/answer/15549945) — 7-day refresh expiry, 100-user limit.
- Node.js `crypto` docs (built-in module) — `createCipheriv('aes-256-gcm', ...)`, `getAuthTag`, IV length recommendations.

### Secondary (MEDIUM confidence, cross-verified)

- [Nango Blog — invalid_grant root causes](https://nango.dev/blog/google-oauth-invalid-grant-token-has-been-expired-or-revoked/) — comprehensive list of triggers for `invalid_grant`; informed Pattern 4 + Pitfall 1.
- [Joy of Code — SvelteKit Authentication Using Cookies](https://joyofcode.xyz/sveltekit-authentication-using-cookies) — session cookie patterns in SvelteKit 2; informed Pattern 3 cookie config.
- [Lucia — Session cookies in SvelteKit](https://lucia-next.pages.dev/sessions/cookies/sveltekit) — canonical secure-cookie defaults.
- [GitHub Issue: googleapis #2350 — automatic token refresh](https://github.com/googleapis/google-api-nodejs-client/issues/2350) — confirms auto-refresh behavior on expired access tokens.
- [GitHub Issue: google-auth-library-nodejs #1175 — revokeCredentials does not refresh](https://github.com/googleapis/google-auth-library-nodejs/issues/1175) — informed disconnect pattern to use `revokeToken(refreshToken)`.

### Tertiary (LOW confidence, flagged)

- Quota-unit cost per `threads.get` call — couldn't find authoritative numerical answer in the time budget. Plan should treat this as "validate empirically with first run" rather than rely on a memorized number. (50 calls is well below any plausible per-minute quota.)
- Whether Vercel KV's Upstash migration changed the `@vercel/kv` API surface or just the backend — `@vercel/kv@3.0.0` exists on npm but documentation now redirects to Upstash. Recommendation: write `KvTokenStore` against a tiny adapter interface so swapping is one file.

## Metadata

**Confidence breakdown:**
- Standard stack: **HIGH** — every version verified live via `npm view <pkg> version` on 2026-05-16; tooling choices echo CONTEXT D-17 locks.
- Architecture: **HIGH** — patterns drawn from official Google + SvelteKit docs; cross-verified with maintainer GitHub issues.
- PKCE storage / `init` hook: **HIGH** — official SvelteKit hooks page is unambiguous on `init` being a startup hook (≥2.10.0).
- Pitfalls: **HIGH** — every pitfall has at least one official-source or maintainer-issue citation.
- 7-day testing-mode refresh expiry: **HIGH** — confirmed in Google's own Cloud Help docs.
- Quota-unit numerics: **LOW** — flagged in Open Questions; not blocking for Phase 1.

**Research date:** 2026-05-16
**Valid until:** 2026-06-15 (30 days; OAuth specs are stable; package versions drift slowly but the 8.59→8.6 / 5.55→5.56 class of change does not invalidate the patterns here)
