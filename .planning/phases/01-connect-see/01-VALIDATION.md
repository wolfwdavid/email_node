---
phase: 1
slug: connect-see
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-05-16
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 4.x (scaffolded via `sv create`; runs as a Vite 6 plugin) |
| **Config file** | `vite.config.ts` (vitest config is plugin-style) |
| **Quick run command** | `npm run lint && npm run check && npm run test -- --run` |
| **Full suite command** | `npm run lint && npm run check && npm run test -- --run && npm run build` |
| **Estimated runtime** | ~30 seconds (quick), ~60 seconds (full) |

CONTEXT D-17 defers most unit tests to Phase 2. Three security-critical unit tests are recommended for Phase 1 (see "Wave 0 Requirements" below) — Planner should surface this to user as a CONTEXT amendment.

---

## Sampling Rate

- **After every task commit:** Run `npm run lint && npm run check && npm run test -- --run` (lint + svelte-check + vitest; exits 0 with zero tests)
- **After every plan wave:** Run quick command + `npm run build` (catches adapter-node config errors)
- **Before `/gsd:verify-work`:** Full suite green + manual end-to-end smoke against a real Gmail test account
- **Max feedback latency:** ~60 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 01-01-* | 01-01 | 1 | META-* (scaffold only) | sanity | `npm run lint && npm run check && npm run test -- --run && npm run build` | ✅ (scaffolded) | ⬜ pending |
| 01-02-crypto | 01-02 | 2 | AUTH-01 | unit | `npm run test -- src/lib/server/crypto.test.ts` | ❌ Wave 0 (recommended) | ⬜ pending |
| 01-02-refresh-lock | 01-02 | 2 | AUTH-02 | unit | `npm run test -- src/lib/server/gmail/client.test.ts` | ❌ Wave 0 (recommended) | ⬜ pending |
| 01-02-boot-assert | 01-02 | 2 | META-05 | unit (init hook) | `npm run test -- src/hooks.server.test.ts` | ❌ Wave 0 (optional) | ⬜ pending |
| 01-02-oauth-roundtrip | 01-02 | 2 | AUTH-01 | manual smoke | Click Connect, complete consent, verify sealed `token-store.json` | n/a | ⬜ pending |
| 01-02-refresh-auto | 01-02 | 2 | AUTH-02 | manual smoke | Wait >1hr; refresh `/universe`; no re-login | n/a | ⬜ pending |
| 01-02-invalid-grant | 01-02 | 2 | AUTH-02 | manual smoke | Corrupt token store; expect redirect to `/reconnect` | n/a | ⬜ pending |
| 01-02-revoke | 01-02 | 2 | AUTH-03 | manual smoke | Click Disconnect → confirm Google permissions page no longer lists app | n/a | ⬜ pending |
| 01-03-privacy-gate | 01-03 | 3 | META-01 | unit (handler) | `npm run test -- src/routes/api/auth/start/+server.test.ts` | ❌ Wave 0 (recommended) | ⬜ pending |
| 01-03-privacy-ui | 01-03 | 3 | META-01 | manual smoke | Fresh browser → `/` → button disabled until checkbox ticked | n/a | ⬜ pending |
| 01-03-thread-list | 01-03 | 3 | AUTH-01 | manual smoke | 50 threads render with subject/sender/date | n/a | ⬜ pending |
| 01-03-dev-prod-split | 01-03 | 3 | META-05 | manual (GCP UI) | Two GCP OAuth clients exist; non-overlapping redirect URIs | n/a | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

**Strictly per CONTEXT D-17 (defer tests to Phase 2):**

- [ ] `vitest` + `@playwright/test` scaffolded via `sv create`; `npm run test -- --run` exits 0 with zero tests

**Recommended amendment (planner should surface to user):**

- [ ] `src/lib/server/crypto.test.ts` — round-trip `seal`/`unseal` + tamper detection (flip a byte → expect throw)
- [ ] `src/lib/server/gmail/client.test.ts` — `inflightRefresh` single-flight lock with two parallel calls
- [ ] `src/routes/api/auth/start/+server.test.ts` — server-side privacy gate (no acceptance flag → redirect)

Rationale: these three cover the highest-risk pure logic (crypto, concurrency, server-side gate). They are *security* tests, not feature tests, and fit the spirit of the D-17 carve-out.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| OAuth round-trip end-to-end | AUTH-01 | Requires real Google consent screen + redirect | Run dev server → click "Connect Gmail" → complete consent → verify redirect to `/universe` → verify `token-store.json` exists and is sealed (not plain JSON) |
| Transparent access-token refresh | AUTH-02 | Requires waiting for token expiry (~1 hour) | Complete OAuth; wait >1 hour; navigate to `/universe`; page must load without re-login prompt |
| `invalid_grant` → `/reconnect` | AUTH-02 | Cannot easily simulate Google revoking without manual corruption | Corrupt `token-store.json` bytes; trigger any Gmail-backed page; expect redirect to `/reconnect` |
| Disconnect revokes at Google | AUTH-03 | Requires inspection of Google account permissions page | Click "Disconnect Gmail" → confirm; visit https://myaccount.google.com/permissions → app should no longer appear |
| Privacy disclosure on first run | META-01 | UI gate behavior; deferred E2E to Phase 2 | Fresh browser (clear cookies) → load `/` → verify 4 disclosure bullets + checkbox + disabled Connect button |
| Dev/prod OAuth client split | META-05 | GCP Console UI inspection | Verify two distinct OAuth client IDs in GCP Console with non-overlapping authorized redirect URIs |
| Env-hostname mismatch hard fail | META-05 | Boot-time behavior; rename env vars and observe | Set `OAUTH_REDIRECT_URI` to a hostname that doesn't match request hostname; `npm run dev` must exit non-zero with a clear error |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references (3 recommended security tests + scaffold)
- [ ] No watch-mode flags (vitest runs with `--run`)
- [ ] Feedback latency < 60s
- [ ] `nyquist_compliant: true` set in frontmatter after Wave 0 lands

**Approval:** pending
