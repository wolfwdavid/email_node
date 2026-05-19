---
phase: 2
slug: persistence-sync
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-05-19
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Generated from `02-RESEARCH.md` §"Validation Architecture".

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest 4.1.6 (already installed) |
| **Config file** | `vite.config.ts` (`test.include: ['src/**/*.{test,spec}.{js,ts}']`, `environment: 'node'`) |
| **Quick run command** | `npm test` (`vitest --run`) |
| **Full suite command** | `npm test && npm run test:e2e` |
| **E2E** | Playwright 1.60.0 (already installed) |
| **Estimated runtime** | ~3–5s unit/integration, ~30–60s with E2E |

**Environment note:** Dexie tests need `happy-dom` or `jsdom`. The current global env is `'node'` (server tests need this). **Recommendation:** add `happy-dom` as a dev dependency and use a per-file `// @vitest-environment happy-dom` docblock for any test that touches Dexie. Do not change the global env.

Install: `npm install -D happy-dom`

---

## Sampling Rate

- **After every task commit:** Run `npm test` (unit + integration, ~3–5s)
- **After every plan wave:** Run `npm test && npm run test:e2e`
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** 5 seconds (unit/integration only)

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 02-01-* | 01 | 1 | SYNC-04 | Integration | `npm test -- src/lib/db/messages.test.ts` | ❌ W0 | ⬜ pending |
| 02-01-* | 01 | 1 | META-04 | Unit | `npm test -- src/lib/db/errors.test.ts` | ❌ W0 | ⬜ pending |
| 02-02-* | 02 | 2 | SYNC-03 | Unit | `npm test -- src/lib/sync/backoff.test.ts` | ❌ W0 | ⬜ pending |
| 02-02-* | 02 | 2 | SYNC-03 | Unit | `npm test -- src/lib/server/gmail/batch-client.test.ts` | ❌ W0 | ⬜ pending |
| 02-03-* | 03 | 3 | SYNC-01 | E2E | `npm run test:e2e -- --grep "first render"` | ❌ W0 | ⬜ pending |
| 02-03-* | 03 | 3 | SYNC-06 | Integration | `npm test -- src/lib/sync/state-machine.test.ts` | ❌ W0 | ⬜ pending |
| 02-03-* | 03 | 3 | SYNC-05 | Unit (component) | `npm test -- src/lib/components/SyncChip.test.ts` | ❌ W0 | ⬜ pending |
| 02-04-* | 04 | 4 | SYNC-02 | Unit (timer mock) | `npm test -- src/lib/sync/incremental-poll.test.ts` | ❌ W0 | ⬜ pending |
| 02-04-* | 04 | 4 | SYNC-07 | Integration | `npm test -- src/lib/sync/incremental-poll.test.ts` | ❌ W0 | ⬜ pending |
| 02-03/04-* | 03/04 | 3/4 | READ-01, READ-02 | E2E | `npm run test:e2e -- --grep "drawer"` | ❌ W0 | ⬜ pending |
| 02-03/04-* | 03/04 | 3/4 | META-04 | E2E | `npm run test:e2e -- --grep "error flyout"` | ❌ W0 | ⬜ pending |

*Task IDs are placeholders pending planner output. Plan filenames map: `02-01-PLAN.md` → tasks `02-01-XX`. Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky.*

---

## Wave 0 Requirements

Tests + mocks below MUST be stubbed before downstream tasks consume them.

- [ ] `src/lib/sync/backoff.test.ts` — covers SYNC-03 backoff schedule (1s/2s/4s/8s/60s + `Retry-After`)
- [ ] `src/lib/sync/state-machine.test.ts` — covers SYNC-06 transitions + resume-after-crash
- [ ] `src/lib/sync/incremental-poll.test.ts` — covers SYNC-02 cadence + SYNC-07 404 fallback
- [ ] `src/lib/db/errors.test.ts` — covers META-04 rolling-100 prune
- [ ] `src/lib/db/messages.test.ts` — covers SYNC-04 `bulkPut` idempotence
- [ ] `src/lib/server/gmail/batch-client.test.ts` — covers SYNC-03 batch endpoint mechanics (≤100 IDs, multipart parsing, sub-request status)
- [ ] `src/lib/components/SyncChip.test.ts` — covers SYNC-05 chip text per state
- [ ] `src/mocks/handlers.ts` — MSW handler definitions for `users.messages.list`, `/batch/gmail/v1`, `users.history.list`
- [ ] `src/mocks/fixtures/` — fixture message data (deterministic 30-day window)
- [ ] `tests/e2e/sync.spec.ts` — Playwright E2E covering first-render, drawer, chip rate-limit, error flyout
- [ ] `npm install -D happy-dom` — test environment for IndexedDB

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Initial sync against a real Gmail account renders first sender row in <5s | SYNC-01 (real-network proof) | Automated E2E uses mocked Gmail; production-network latency is environment-dependent | Connect a Gmail account with ≥100 threads in last 30 days, time from consent to first row visible. Should be <5s on a typical broadband connection. |
| Incremental sync picks up genuinely-new mail within 5min (focused tab) | SYNC-02 (real-network proof) | Mocked history.list cannot replicate Gmail's actual push latency | Leave tab focused, send self an email from another account, time until new sender row appears. Expect ≤5min. |
| Closing the tab mid-sync and reopening resumes from checkpoint | SYNC-06 (manual edge) | Hard to script the exact "tab closes mid-batch" window deterministically; integration test covers the checkpoint mechanism but the lived behavior should be eyeballed once | Start sync on a large account, close tab while chip shows `syncing recent · 50 / 2000`. Reopen. Confirm: count resumes from ~50, no full re-fetch. |
| Chip visual states (amber accent, count badge) read correctly | SYNC-05 (visual quality) | DOM tests assert text/data-testid presence but not pixel/colour quality | Trigger 429 mock or unplug network briefly; confirm chip turns amber, returns to neutral on recovery, badge increments and persists after dismissal of warning. |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s for unit/integration
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
