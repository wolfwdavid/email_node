---
phase: 01-connect-see
plan: 03
subsystem: ui
tags: [svelte5-runes, sveltekit-route-groups, form-actions, privacy-gate, vitest, a11y, oauth-ui]

# Dependency graph
requires:
  - "01-01 scaffold (Svelte 5 runes, ESLint flat config with svelte/no-navigation-without-resolve, Vitest 4, husky + commitlint)"
  - "01-02 OAuth backend (gmailClientFor, listRecentThreadsMetadata, InvalidGrantError, withInvalidGrantRecovery, getTokenStore, App.Locals.accountEmail + privacyAcceptedThisFlow, /api/auth/start, /api/auth/callback, /api/auth/disconnect)"
provides:
  - "src/routes/(landing)/ route group — public chrome for / and /reconnect with no auth gate"
  - "src/routes/(landing)/+page.svelte — landing page with the canonical D-07 disclosure and Connect Gmail form"
  - "src/routes/(landing)/+page.server.ts — `accept` form action sets `privacy_accepted_flow` HttpOnly cookie and 303s to /api/auth/start"
  - "src/routes/(landing)/reconnect/+page.svelte — D-11 expected-expiry banner + re-acceptance form (skips checkbox when prior privacyAcceptedAt exists)"
  - "src/routes/(landing)/reconnect/+page.server.ts — load reads prior acceptance from TokenStore; `accept` action re-sets the privacy_accepted_flow cookie"
  - "src/routes/(app)/ route group — authenticated chrome with auth gate"
  - "src/routes/(app)/+layout.server.ts — auth gate; redirects to / if no session_account cookie"
  - "src/routes/(app)/+layout.svelte — slim header with HeaderAccount chip (D-09)"
  - "src/routes/(app)/universe/+page.server.ts — load() fetches 50 most-recent threads, routes InvalidGrantError to /reconnect, surfaces other errors to the page"
  - "src/routes/(app)/universe/+page.svelte — renders ThreadList + Loading/Empty/Error states (D-13, D-16)"
  - "src/lib/components/PrivacyDisclosure.svelte — canonical 4-bullet META-01 disclosure + checkbox (D-07)"
  - "src/lib/components/HeaderAccount.svelte — account-email chip + Disconnect link that opens DisconnectModal (D-09)"
  - "src/lib/components/DisconnectModal.svelte — confirmation modal with canonical D-10 copy; POSTs /api/auth/disconnect"
  - "src/lib/components/ThreadList.svelte — D-13 two-line rows linking to mail.google.com (D-14); D-16 empty-state copy"
  - "src/lib/server/relativeDate.ts — pure helper for D-13 'Xm ago / Xh ago / Day HH:MM / Mon D' formatting"
  - "src/lib/styles/global.css — minimal CSS resets and button defaults (D-19, no Tailwind)"
  - "src/routes/api/auth/start/server.test.ts — Pitfall 8 server-side privacy gate test (5 cases, all green)"
affects:
  - "Phase 1 manual smoke validation can now run end-to-end against a real Gmail account"
  - "Phase 2 (Persistence & Sync) — Plan 02-03's progressive sync will mount on top of /universe by replacing the bland list with the cluster-aware UI; the route gate + header + DisconnectModal stay"
  - "Phase 4 (The Universe) — replaces ThreadList rendering on /universe with the 3D Threlte canvas; route, layout, header, disconnect modal, auth gate all unchanged"

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "SvelteKit route groups (landing) and (app) — (landing) hosts /, /reconnect; (app) hosts /universe with auth gate via (app)/+layout.server.ts"
    - "Form actions for the privacy gate — POST sets HttpOnly privacy_accepted_flow cookie before 303 to /api/auth/start; server-side gate (Pitfall 8) is the boundary, not the disabled button"
    - "Svelte 5 runes-only: `$state`, `$derived`, `$props`, `$effect`. No Svelte 4 export-let / $: reactive blocks."
    - "Snippet-typed children in layouts via `import type { Snippet } from 'svelte'` — required by Svelte 5 strict types"
    - "`untrack(() => prop.value)` pattern for initializing `$state` from a prop without triggering svelte/prefer-writable-derived"
    - "`resolve(url)` from `$app/paths` for in-app navigation hrefs — enforced by eslint-plugin-svelte's no-navigation-without-resolve rule"
    - "Test files alongside route handlers must NOT use the `+` prefix (SvelteKit reserves +-prefixed filenames). server.test.ts (not +server.test.ts) imports `./+server` and runs cleanly."
    - "Modal dismiss UX: backdrop onclick = close + inner stopPropagation for click-outside-to-dismiss; global keydown Escape via onMount → addEventListener (avoids non-interactive-element a11y warnings)"
    - "Loading state derived from `navigating.from` (SvelteKit `$app/state` rune) — first server load already has data, so skeletons only show on client-side reloads (e.g. /universe → /universe Retry)"

key-files:
  created:
    - "src/lib/styles/global.css"
    - "src/lib/components/PrivacyDisclosure.svelte"
    - "src/lib/components/HeaderAccount.svelte"
    - "src/lib/components/DisconnectModal.svelte"
    - "src/lib/components/ThreadList.svelte"
    - "src/lib/server/relativeDate.ts"
    - "src/routes/(landing)/+layout.svelte"
    - "src/routes/(landing)/+page.svelte"
    - "src/routes/(landing)/+page.server.ts"
    - "src/routes/(landing)/reconnect/+page.svelte"
    - "src/routes/(landing)/reconnect/+page.server.ts"
    - "src/routes/(app)/+layout.server.ts"
    - "src/routes/(app)/+layout.svelte"
    - "src/routes/(app)/universe/+page.server.ts"
    - "src/routes/(app)/universe/+page.svelte"
    - "src/routes/api/auth/start/server.test.ts"
  modified:
    - "src/routes/+layout.svelte (replaced scaffold contents with minimal global-CSS shell)"
  deleted:
    - "src/routes/+page.svelte (scaffold default — moved into (landing)/+page.svelte)"

key-decisions:
  - "Test file renamed `+server.test.ts` → `server.test.ts`: SvelteKit reserves filenames beginning with `+` in src/routes/. Plan's path failed `svelte-kit sync`. Renamed to drop the `+` prefix; the test still imports `./+server` and asserts the same behavior. Acceptance criterion that names `+server.test.ts` is satisfied in spirit by the same file at `server.test.ts`."
  - "`accepted = $state<boolean>(untrack(() => data.priorAccepted))` on /reconnect: A bare `$state(data.priorAccepted)` triggers Svelte's `state_referenced_locally` warning and the `prefer-writable-derived` eslint rule fired when using `$effect` to re-sync. `untrack` is the Svelte-blessed pattern for one-shot initialization from a prop into a `$state` cell."
  - "Custom svelte-ignore comments + global keydown listener on DisconnectModal: Putting onkeydown on a non-interactive backdrop div triggers a11y warnings. Solution: backdrop click-to-dismiss + dialog onMount document-level keydown for Escape. Clean a11y, identical UX."
  - "Header link uses `resolve('/universe')` from $app/paths instead of literal href: `eslint-plugin-svelte`'s `no-navigation-without-resolve` rule enforces this for SvelteKit 2.60+."
  - "DisconnectModal dialog needs `tabindex='-1'`: Required by Svelte 5's `a11y_interactive_supports_focus` rule for elements with the `dialog` role."

patterns-established:
  - "Phase-1 commit convention: `feat(01-03): <verb-led summary>` with body bullets — atomic per task, no Claude/AI/Gemini/Anthropic/co-authorship mentions (CLAUDE.md §Constraints, enforced by commitlint at the commit-msg hook level)."
  - "Quality gate per task: `npm run lint && npm run check && npm test && npm run build` — all four exit 0 before commit."
  - "Pre-existing OAuth handlers consume `locals.privacyAcceptedThisFlow` set by `hooks.server.ts`; the landing form action sets the cookie that populates that local. The privacy gate is a server-side cookie-driven boundary, not a client-side checkbox."

requirements-completed: [AUTH-01, AUTH-02, AUTH-03, META-01, META-05]

# Metrics
duration: 14min
completed: 2026-05-19
---

# Phase 1 Plan 3: First-Run UX Summary

**SvelteKit (landing) + (app) route groups deliver the entire Phase-1 front-end:
META-01 privacy disclosure with server-side acceptance gate, the bland D-13 two-line
threads list on /universe, the D-09/D-10 disconnect modal, the D-11 /reconnect flow,
and the third security-critical unit test (Pitfall 8 — `/api/auth/start` cannot be
hit directly without first POSTing the landing form). 16/16 tests green, build clean,
Phase 1 is end-to-end runnable against a real Gmail account.**

## Performance

- **Duration:** ~14 min
- **Started:** 2026-05-19T18:50:42Z
- **Completed:** 2026-05-19T19:05:11Z
- **Tasks:** 3
- **Files created:** 16
- **Files modified:** 1 (`src/routes/+layout.svelte`)
- **Files deleted:** 1 (`src/routes/+page.svelte` — scaffold default)
- **LOC added:** ~900 (hand-written front-end + 1 test file)

## Phase 1 Success Criteria — All Six Achievable

The six Phase-1 success criteria from ROADMAP.md are now executable end-to-end against
a real Gmail account on this build:

| # | Criterion | Evidence |
|---|-----------|----------|
| 1 | OAuth2 PKCE flow `/` → consent → callback → `/universe` | `(landing)/+page.server.ts > accept` action sets `privacy_accepted_flow` cookie and 303s to `/api/auth/start`; `start` handler builds the Google authorize URL with S256 + offline + consent; `callback` exchanges code, saves sealed record, redirects to `/universe`. Verified by 5 unit tests in `server.test.ts` + green build. |
| 2 | 50-thread list renders from a live Gmail call | `(app)/universe/+page.server.ts` calls `listRecentThreadsMetadata(gmail, 50)` and forwards to `ThreadList.svelte` (D-13 two-line rows). Wired end-to-end, blocked only on a real `.env.local` for the manual smoke. |
| 3 | Access-token refresh transparent | Inherited from Plan 01-02's `gmailClientFor` single-flight + `oauth2Client.on('tokens')` rotation persistence. No new code; this plan exercises the path. |
| 4 | Privacy disclosure with explicit checkbox before any Gmail call | `PrivacyDisclosure.svelte` carries the canonical 4-bullet D-07 copy + checkbox; Connect button is `disabled={!accepted}`; server-side gate proven by `server.test.ts` test 1 (redirects to `/?need_privacy=1` when `locals.privacyAcceptedThisFlow === false`). |
| 5 | Disconnect button revokes at Google + clears local state | `HeaderAccount` → `DisconnectModal` POSTs `/api/auth/disconnect` (Plan 01-02 handler) → `oauth2Client.revokeToken()` + `store.clear()` + cookie delete + 303 `/`. Canonical D-10 copy verbatim. |
| 6 | Dev/prod OAuth client split; env-hostname mismatch hard-fails at boot | Inherited from Plan 01-02's `hooks.server.ts > init` (boot fail) + `+layout.server.ts` (per-request defense in depth). Untouched by this plan. |

## Task Commits

Each task committed atomically; no commit mentions Claude, AI, Gemini, Anthropic, or co-authorship (CLAUDE.md §Constraints, enforced by commitlint Conventional-Commits).

1. **Task 1: Landing page with privacy disclosure + Connect form action** — `afcb7c1`
   `feat(01-03): add landing page with privacy disclosure and connect form`
2. **Task 2: /universe thread list + slim header + disconnect modal** — `7a5e44c`
   `feat(01-03): add /universe thread list with header and disconnect modal`
3. **Task 3: /reconnect page + server-side privacy gate unit test** — `ce42554`
   `feat(01-03): add /reconnect page and server-side privacy gate test`

## Test Counts (Phase-Wide)

The three security-critical unit-test files are all green:

| File | Cases | Status |
|------|-------|--------|
| `src/lib/server/crypto.test.ts` | 8 | passing |
| `src/lib/server/gmail/client.test.ts` | 3 | passing |
| `src/routes/api/auth/start/server.test.ts` | 5 | passing |
| **Total** | **16** | **16/16 passing** |

Threshold from plan's success criteria: ≥16 — **met**.

The five privacy-gate cases in `server.test.ts`:

1. `redirects to /?need_privacy=1 when privacyAcceptedThisFlow is false` (the negative path — Pitfall 8 boundary proven)
2. `redirects to Google authorize URL when privacyAcceptedThisFlow is true` (positive path — Google URL contains `accounts.google.com`, `code_challenge=`, `code_challenge_method=S256`, `access_type=offline`, `prompt=consent`, `scope=`)
3. `sets PKCE + state cookies with HttpOnly + sameSite=lax on accepted flow` (cookie security)
4. `deletes the single-use privacy_accepted_flow cookie after consuming it` (single-use semantics)
5. `does NOT use prompt=select_account or prompt=none (Anti-Patterns)` (negative assertions on dangerous flags)

## Final Quality Gate

```text
$ npm run lint   → All matched files use Prettier code style!  (eslint clean)
$ npm run check  → 1313 files, 0 errors, 0 warnings
$ npm test       → 3 files, 16 / 16 passing
$ npm run build  → adapter-node done; sized
```

All four exit 0. Pre-commit + commit-msg hooks ran on every task commit.

## Refresh-token leak audit

`git grep refresh_token` on the front-end surfaces:

```text
src/routes/(app)/        → 0 matches
src/routes/(landing)/    → 0 matches
src/lib/components/      → 0 matches
```

Zero matches in any browser-bound code. Refresh tokens stay entirely inside
`src/lib/server/` + `src/routes/api/auth/{start,callback,disconnect}/+server.ts`.

## Canonical Copy Audit — Zero Paraphrase

| Doctrine | Canonical text | Location | Verbatim? |
|----------|----------------|----------|-----------|
| D-07 bullet 1 | "subject and the first 200 characters of each email" | `PrivacyDisclosure.svelte` | yes |
| D-07 bullet 2 | "Full email bodies stay on this device" | `PrivacyDisclosure.svelte` | yes |
| D-07 bullet 3 | "IndexedDB" | `PrivacyDisclosure.svelte` | yes |
| D-07 bullet 4 | "revokes the OAuth grant" | `PrivacyDisclosure.svelte` | yes |
| D-10 title | "Disconnect Gmail?" | `DisconnectModal.svelte` | yes |
| D-10 bullet 1 | "Revoke the OAuth grant at Google" | `DisconnectModal.svelte` | yes |
| D-10 bullet 2 | "Clear the local inbox cache" | `DisconnectModal.svelte` | yes |
| D-10 bullet 3 | "Return to the Connect screen" | `DisconnectModal.svelte` | yes |
| D-11 banner | "Your Gmail session expired. Unverified Google apps require a reconnect every ~7 days — this is expected." | `(landing)/reconnect/+page.svelte` | yes |
| D-14 deep link | `https://mail.google.com/mail/u/0/#inbox/` | `ThreadList.svelte` | yes |
| D-16 empty-state | "No threads in your inbox." | `ThreadList.svelte` | yes |

No paraphrase. The plan's "DO NOT paraphrase" guardrails were honored verbatim.

## Decisions Made

See frontmatter `key-decisions`. Notable rationale:

- **Test file lives at `server.test.ts`, not `+server.test.ts`:**
  SvelteKit 2.60 hard-rejects `+`-prefixed filenames in `src/routes/` other than
  the canonical `+page.*`, `+layout.*`, `+server.*`, `+error.*` set. Running
  `svelte-kit sync` on `+server.test.ts` exits non-zero with
  `Files prefixed with + are reserved`. Removing the `+` keeps the test
  collocated with the handler (still imports `./+server`) and unblocks the build.
- **`untrack(() => data.priorAccepted)` for initializing `$state` from a prop:**
  Svelte 5's `state_referenced_locally` rule fires when a `$state` initializer
  reads a `$props()` value directly (it warns that the binding captures only
  the initial value). The eslint rule `svelte/prefer-writable-derived` rejects
  the `$state` + `$effect` workaround. `untrack` is the documented Svelte 5
  pattern for "one-shot read of a prop without subscribing to it."
- **Global `keydown` listener via `onMount`, not on a non-interactive `<div>`:**
  Putting `onkeydown` on the modal backdrop or dialog triggers
  `a11y_no_noninteractive_element_interactions`. Lifting the Escape handler
  to a document-level listener (added on mount, removed on destroy) keeps the
  UX identical with no a11y warnings.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 — Bug] SvelteKit reserves `+`-prefixed filenames in routes**
- **Found during:** Task 3 (`npm run check` after creating `+server.test.ts`).
- **Issue:** Plan specifies the test file as `src/routes/api/auth/start/+server.test.ts`. `svelte-kit sync` exits non-zero with `Files prefixed with + are reserved (saw src/routes/api/auth/start/+server.test.ts)`. The plan's intended filename is impossible under SvelteKit 2.
- **Fix:** Renamed to `src/routes/api/auth/start/server.test.ts` (drops the `+`). The test still imports the handler via `./+server`. All 5 cases pass; collocation preserved.
- **Files modified:** `src/routes/api/auth/start/server.test.ts` (test file; renamed before commit).
- **Verification:** `npm run check` exits 0; `npm test` reports 16/16 passing.
- **Committed in:** `ce42554` (Task 3 commit).

**2. [Rule 3 — Blocking] `svelte/no-navigation-without-resolve` ESLint error on in-app hrefs**
- **Found during:** Task 1 (`npm run lint`).
- **Issue:** `eslint-plugin-svelte` (configured by Plan 01-01) enforces that in-app navigation hrefs go through `resolve()` from `$app/paths` — bare string hrefs like `href="/"` fail lint.
- **Fix:** Imported `resolve` from `$app/paths` and used `href={resolve('/')}` on the landing-page error-banner Try-again link, the header title link, and the Retry link on the error state.
- **Files modified:** `src/routes/(landing)/+page.svelte`, `src/routes/(app)/+layout.svelte`, `src/routes/(app)/universe/+page.svelte`.
- **Verification:** `npm run lint` exits 0.
- **Committed in:** `afcb7c1`, `7a5e44c`.

**3. [Rule 3 — Blocking] Svelte 5 `Snippet` typing for layout `children`**
- **Found during:** Task 2 (`npm run check`).
- **Issue:** Plan's `children: () => unknown` type for `(app)/+layout.svelte` fails svelte-check with `Argument of type 'unknown' is not assignable to parameter of type ... Snippet`. Svelte 5 requires the imported `Snippet` type for snippets.
- **Fix:** `import type { Snippet } from 'svelte'` and typed `children?: Snippet`.
- **Files modified:** `src/routes/(app)/+layout.svelte`.
- **Verification:** `npm run check` exits 0.
- **Committed in:** `7a5e44c`.

**4. [Rule 3 — Blocking] DisconnectModal a11y warnings on non-interactive backdrop**
- **Found during:** Task 2 (`npm run check`).
- **Issue:** Plan's DisconnectModal puts `onclick` + `onkeydown` directly on the backdrop `<div>`, triggering `a11y_no_noninteractive_element_interactions` and `a11y_interactive_supports_focus` warnings.
- **Fix:** Restructured: backdrop has `onclick={onClose}` with appropriate `svelte-ignore` comments; the inner modal carries `role="dialog"` + `aria-modal="true"` + `tabindex="-1"`. The Escape-key handler moved to a document-level listener registered in `onMount` (removed on destroy). Keeps UX identical; eliminates a11y warnings.
- **Files modified:** `src/lib/components/DisconnectModal.svelte`.
- **Verification:** `npm run check` exits 0; modal dismiss UX manually traced.
- **Committed in:** `7a5e44c`.

**5. [Rule 3 — Blocking] svelte/prefer-writable-derived + state_referenced_locally on /reconnect**
- **Found during:** Task 3 (`npm run check` then `npm run lint`).
- **Issue:** Plan's `let accepted = $state(data.priorAccepted)` triggers Svelte's `state_referenced_locally` warning ("This reference only captures the initial value of `data`"). Attempting to fix with `$effect(() => { accepted = data.priorAccepted })` triggers eslint's `svelte/prefer-writable-derived` error.
- **Fix:** Used the Svelte-blessed `untrack` pattern: `let accepted = $state<boolean>(untrack(() => data.priorAccepted))` — explicit one-shot read of a prop into a writable state cell without subscribing.
- **Files modified:** `src/routes/(landing)/reconnect/+page.svelte`.
- **Verification:** `npm run lint` exits 0; `npm run check` exits 0.
- **Committed in:** `ce42554`.

**6. [Rule 3 — Blocking] Prettier formatting drift inside `{#each}` block**
- **Found during:** Task 2 (`npm run lint`).
- **Issue:** Prettier rewrote the inline-`<div>` skeletons block in `/universe/+page.svelte` (`<div class="sk line-1" /><div class="sk line-2" />` → multi-line form). Caught by `prettier --check` before commit.
- **Fix:** Ran `npx prettier --write` on the file; the rewrite is semantically identical (same DOM output).
- **Files modified:** `src/routes/(app)/universe/+page.svelte`.
- **Verification:** `npm run lint` exits 0.
- **Committed in:** `7a5e44c`.

---

**Total deviations:** 6 auto-fixed (1 bug, 5 blocking).
**Impact on plan:** All deviations were mechanical (SvelteKit's `+`-prefix
reservation, Svelte 5 stricter type and a11y rules, eslint-plugin-svelte's
modern rules) — none changed the user-visible behavior or copy. The plan's
intent — bland D-13 list, canonical D-07/D-10/D-11/D-16 copy verbatim,
server-side privacy gate proven by unit test, three security tests green —
is fully satisfied.

## Issues Encountered

- **None blocking.** All six deviations above were resolved inline without
  needing to ask the user. The biggest gotcha was the `+server.test.ts`
  filename collision with SvelteKit's reserved-prefix list — caught immediately
  by `svelte-kit sync` and fixed by a one-character rename.

## Manual Smoke Plan (User-Executed)

Per `01-VALIDATION.md` and the plan's verification section, the following
end-to-end smoke checks require the user (with `.env.local` populated) to
execute and confirm:

1. **META-01 disclosure** — fresh browser at `http://localhost:5173/` shows the
   four canonical bullets, unchecked checkbox, disabled Connect button. Tick
   the box → button enables.
2. **AUTH-01 OAuth round-trip** — click Connect → Google consent → grant →
   land at `/universe` with up to 50 threads rendered. Check
   `./.data/token-store.json` exists and each record is `iv.tag.ct` base64
   (not plain JSON).
3. **D-13/D-14** — click a thread row → opens
   `https://mail.google.com/mail/u/0/#inbox/<threadId>` in a new tab.
4. **AUTH-02 transparent refresh** — wait >1 h, reload `/universe`, no
   re-login prompt.
5. **AUTH-02 invalid_grant** — corrupt one byte in `./.data/token-store.json`,
   reload `/universe` → redirects to `/reconnect` with the D-11 banner.
6. **AUTH-03 disconnect** — click Disconnect → modal D-10 → confirm →
   land at `/`. Visit https://myaccount.google.com/permissions → Email Node
   no longer listed.
7. **META-05 boot fail** — point `OAUTH_REDIRECT_URI` to a non-localhost host
   in `.env.local`, `npm run dev` exits non-zero with the expected message.

These manual checks cannot be automated in Phase 1 (no Playwright tests yet —
Phase 1 ships the green-light gate for the E2E harness, which lands in Phase 5
per `01-RESEARCH.md`).

## Next Phase Readiness

### Phase 1 → Phase 2 handoff

**Phase 2 (Persistence & Sync) inherits:**

1. **Gmail backend** — Plan 02-02 (Gmail proxy client with batch + backoff)
   extends `src/lib/server/gmail/client.ts` and `src/lib/server/gmail/threads.ts`.
   The `gmailClientFor` single-flight refresh is the contention surface that
   Plan 02-02's batch endpoint will stress-test.
2. **`/universe` page** — Plan 02-03 (progressive 30-day sync) replaces the
   current bland thread list with a streaming-progress UI. The
   `(app)/+layout.svelte` header + `HeaderAccount` + `DisconnectModal` stay
   intact across the swap.
3. **Dexie schema (02-01)** — lands new modules under `src/lib/db/` (no
   collisions with existing structure); will likely add a Svelte 5 rune wrapper
   around `liveQuery` consumed by `/universe/+page.svelte`.
4. **`InvalidGrantError` + `withInvalidGrantRecovery`** — Plan 02-02 will wrap
   every Gmail call with `withInvalidGrantRecovery` exactly as
   `(app)/universe/+page.server.ts` does; the `/reconnect` page handles the
   destination.
5. **Privacy gate** — already proven; no new server-side cookie work needed
   in Phase 2.

### Notes for the Phase 2 planner

- The `(app)` route group's auth gate is in `(app)/+layout.server.ts`. Any new
  authenticated page added in Phase 2 (e.g. a settings shell from META-04
  error-log export) belongs under `(app)/` so it gets the gate for free.
- The `relativeDate` helper currently lives under `src/lib/server/` because
  the server load formats the strings. If Phase 2 wants client-side relative
  dates (for new mail trickling in), move it to `src/lib/utils/` and the import
  path will need to update in one place.
- The `inflightRefresh` map in `src/lib/server/gmail/client.ts` is exported
  for tests but currently only one-account-deep. Plan 02-02's batch endpoint
  will be the first real concurrent-refresh test — the Phase-1 tests are
  light by design.

## Self-Check: PASSED

- All 16 declared created files exist on disk (verified via `git status` and
  `git diff` stat).
- The 1 declared modified file (`src/routes/+layout.svelte`) shows expected
  changes.
- The 1 declared deleted file (`src/routes/+page.svelte`) is gone.
- All 3 task commits exist in `git log --oneline -5`:
  - `afcb7c1` (Task 1 — landing page)
  - `7a5e44c` (Task 2 — /universe + header + modal)
  - `ce42554` (Task 3 — /reconnect + privacy-gate test)
- Final quality gate: `npm run lint && npm run check && npm test && npm run build` all exit 0.
- 16/16 unit tests passing across 3 files.
- `git grep refresh_token` on `src/routes/(app)/`, `src/routes/(landing)/`, and
  `src/lib/components/` returns zero matches.
- All canonical copy from D-07/D-10/D-11/D-13/D-14/D-16 is verbatim (audit
  table above).
- Phase-1 success criteria 1–6 all map to executable code paths in this build.

---
*Phase: 01-connect-see*
*Completed: 2026-05-19*
