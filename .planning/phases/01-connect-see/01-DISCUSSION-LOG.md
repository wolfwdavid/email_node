# Phase 1: Connect & See - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in `01-CONTEXT.md` — this log preserves the alternatives considered.

**Date:** 2026-05-16
**Phase:** 01-connect-see
**Areas discussed:** Refresh token at-rest storage, Privacy disclosure UX, Connect / Disconnect / Reconnect UX, 50-thread proof list UI

---

## Gray-area selection

| Option | Description | Selected |
|--------|-------------|----------|
| Refresh token at-rest storage | How/where the encrypted refresh token lives in dev vs prod. | ✓ |
| Privacy disclosure UX | META-01 — where/when shown, wording, persistence, decline behavior. | ✓ |
| Connect / Disconnect / Reconnect UX | Header treatment, disconnect confirmation, revocation recovery. | ✓ |
| 50-thread proof list UI | Throwaway shell vs seed for later, fields shown, click behavior, states. | ✓ |

**User's choice:** All four.

---

## Refresh token at-rest storage

### Q1: Where should the encrypted refresh token live across dev and prod?

| Option | Description | Selected |
|--------|-------------|----------|
| Hybrid: file dev, KV prod | TokenStore interface; sealed JSON file in dev, managed KV (Vercel/Upstash) in prod. | ✓ |
| Sealed file everywhere | Sealed JSON file in dev + volume-mounted file in prod. Pins prod to a node host with persistent disk. | |
| Env-only refresh token | Run OAuth once manually, paste refresh token into env. Zero storage code; brittle to rotation. | |

**User's choice:** Hybrid (Recommended).
**Notes:** Matches STACK.md §11; keeps deployment topology flexible.

### Q2: How should the encryption key be sourced?

| Option | Description | Selected |
|--------|-------------|----------|
| Dedicated `TOKEN_ENCRYPTION_KEY` env var | 32-byte base64, asserted at boot, AES-256-GCM via node:crypto. | ✓ |
| Derived from OAUTH_CLIENT_SECRET | HMAC the client secret. Couples secrets; rotation invalidates stored tokens. | |
| Plaintext on disk (gitignored) | No encryption. Contradicts A-01 posture. | |

**User's choice:** Dedicated env var (Recommended).
**Notes:** Standard pattern; rotates independently of the OAuth client.

### Q3: How should access tokens be cached?

| Option | Description | Selected |
|--------|-------------|----------|
| In-memory only, refresh on demand | Module-level Map keyed by accountEmail; refresh near expiry. | ✓ |
| Same store as refresh token | Persisted; survives restarts. Extra I/O. | |
| Re-exchange on every Gmail call | Stateless. Wasteful, would rate-limit. | |

**User's choice:** In-memory (Recommended).

### Q4: What fields should the stored token record carry?

| Option | Description | Selected |
|--------|-------------|----------|
| Refresh token + account metadata | `{ refreshToken, accountEmail, grantedScopes, createdAt, lastRefreshedAt }`. | ✓ |
| Refresh token only | Minimal; requires /userinfo round-trip for accountEmail. | |
| Full token bundle persisted | Refresh + access + expiry + scopes. Overlaps with Q3. | |

**User's choice:** Refresh + metadata (Recommended).
**Notes:** `privacyAcceptedAt` added later from Privacy disclosure area.

---

## Privacy disclosure UX

### Q1: Where in the auth flow does the disclosure appear?

| Option | Description | Selected |
|--------|-------------|----------|
| Pre-connect landing | Same screen as Connect button; cannot click until checked. | ✓ |
| Post-callback modal | After OAuth return, before token storage. | |
| First-call interceptor | Server returns 412 on first Gmail call until accepted. | |

**User's choice:** Pre-connect landing (Recommended).

### Q2: Where is the acceptance persisted?

| Option | Description | Selected |
|--------|-------------|----------|
| Server-side with the token record | `privacyAcceptedAt` field on TokenStore. | ✓ |
| Client-side localStorage | Flag in localStorage on the app origin. | |
| Both — server authoritative, client hint | Mirror to avoid flash. | |

**User's choice:** Server-side (Recommended).

### Q3: What's the wording / depth of the disclosure?

| Option | Description | Selected |
|--------|-------------|----------|
| Short bullets, plain language | 3-5 bullets covering data flow, local cache, revoke behavior. | ✓ |
| One-paragraph statement | Dense single paragraph. | |
| Sectioned long-form | Multiple headed sections. | |

**User's choice:** Short bullets (Recommended).
**Notes:** Preview wording is the canonical text per D-07 in CONTEXT.md.

### Q4: What happens if the user doesn't check the box?

| Option | Description | Selected |
|--------|-------------|----------|
| Connect button stays disabled | Visible-disabled state with explanatory text. | ✓ |
| Decline → informational dead-end | "Maybe later" button. | |
| Degraded-mode entry | Connect without acceptance, disable Anthropic features. | |

**User's choice:** Button disabled (Recommended).

---

## Connect / Disconnect / Reconnect UX

### Q1: What does the header look like once connected?

| Option | Description | Selected |
|--------|-------------|----------|
| Slim bar: title + email + Disconnect | Single-line top bar. | ✓ |
| Avatar + dropdown | Profile image with menu. | |
| Gear icon → settings page | Build settings now. | |

**User's choice:** Slim bar (Recommended).

### Q2: How does the Disconnect button behave?

| Option | Description | Selected |
|--------|-------------|----------|
| Confirm dialog | Modal: revoke + clear cache + return to connect. | ✓ |
| One-click destructive | No confirm. | |
| Two-step inline "click to confirm" | Compact, no modal. | |

**User's choice:** Confirm dialog (Recommended).
**Notes:** Preview copy is canonical per D-10.

### Q3: Revocation recovery flow (invalid_grant)?

| Option | Description | Selected |
|--------|-------------|----------|
| `/reconnect` page, reuses landing | Same layout, skip disclosure checkbox, expired-session banner. | ✓ |
| Inline banner on current page | No redirect. | |
| Treat as fresh connect | Wipe state, re-show disclosure. | |

**User's choice:** `/reconnect` page (Recommended).

### Q4: Where do you land after OAuth callback?

| Option | Description | Selected |
|--------|-------------|----------|
| Straight to /universe | 302 to the list page. List rendering IS the confirmation. | ✓ |
| Interim "Connected as <email>" screen | Dedicated page with Continue button. | |
| Toast + auto-redirect | Toast + /universe. | |

**User's choice:** Straight to /universe (Recommended).

---

## 50-thread proof list UI

### Q1: What fields does each thread row show?

| Option | Description | Selected |
|--------|-------------|----------|
| Subject + sender + date | Three fields, no snippet. | ✓ |
| + snippet | Adds Gmail's snippet preview. | |
| Subject + date only | Hides sender. | |

**User's choice:** Subject + sender + date (Recommended).
**Notes:** Preview layout is canonical per D-13.

### Q2: What happens when you click a row?

| Option | Description | Selected |
|--------|-------------|----------|
| Open in Gmail in a new tab | `mail.google.com/mail/u/0/#inbox/<threadId>`. | ✓ |
| No click target | Passive list. | |
| Expand row inline | Reveal snippet. | |

**User's choice:** Open in Gmail (Recommended).

### Q3: How long does this list view live in the codebase?

| Option | Description | Selected |
|--------|-------------|----------|
| Throwaway + fallback view | Lives at /universe Phase 1, moves to /threads when canvas lands. | ✓ |
| Permanent secondary list mode | Co-equal toggle alongside galaxy. | |
| Truly throwaway, delete in Phase 4 | Cleanest deletion path. | |

**User's choice:** Throwaway + fallback (Recommended).

### Q4: How should loading / empty / error states behave?

| Option | Description | Selected |
|--------|-------------|----------|
| Three explicit states with copy | Loading skeleton, empty message, error + retry. | ✓ |
| Loading + error only | Skip empty state. | |
| Single spinner for all states | Quickest; contradicts "never silent spinners". | |

**User's choice:** Three explicit states (Recommended).

---

## Claude's Discretion

User explicitly deferred to Claude on:
- Exact file paths within the chosen route-group layout
- The `node:crypto` AES-GCM wrapper API shape
- Typography / spacing of the disclosure (bullets are contractual; visuals are not)
- Skeleton row count + animation for loading state
- `accountEmail` truncation behavior on narrow viewports
- OAuth `prompt` parameter (`select_account` vs `consent`)

## Deferred Ideas

Captured in `01-CONTEXT.md` `<deferred>` section:
- Settings page UI (Phase 6 / META-03)
- Account-mismatch detection on reconnect (Phase 6 revisit)
- OAuth popup vs full-page redirect (v1.1)
- Test fixtures for the proof list (Phase 2)
- Dev/prod CSP headers (Phase 6 deploy validation)
- Pushing OAuth app through Google verification (reassess if shipping beyond owner)
