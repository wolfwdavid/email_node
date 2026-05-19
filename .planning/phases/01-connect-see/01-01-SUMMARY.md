---
phase: 01-connect-see
plan: 01
subsystem: infra
tags: [sveltekit, svelte5, typescript, vite, eslint, prettier, husky, commitlint, vitest, playwright, adapter-node]

# Dependency graph
requires: []
provides:
  - SvelteKit 2.60 + Svelte 5.55 + TS-strict scaffold runnable via `npm run dev`
  - adapter-node (out: build) — portable Node server, no Vercel/Cloudflare lock-in
  - tsconfig.json with strict + verbatimModuleSyntax + isolatedModules + allowJs:false
  - ESLint 10 flat config (Prettier-aware, eslint-plugin-svelte, typescript-eslint)
  - Prettier 3 with prettier-plugin-svelte and .planning/CLAUDE.md ignored
  - Vitest 4 in vite.config.ts with passWithNoTests (D-17 zero-test contract)
  - Playwright 1.60 scaffolded (e2e/.gitkeep + playwright.config.ts) for future smoke tests
  - Husky pre-commit (lint-staged) + commit-msg (commitlint @config-conventional)
  - Documented env contract — GOOGLE_OAUTH_CLIENT_ID/SECRET, OAUTH_REDIRECT_URI, TOKEN_ENCRYPTION_KEY, plus prod-only KV slots and future Anthropic/Voyage/Brandfetch slots
  - .gitignore sealing dev FileTokenStore artifact (token-store.json) and .claude/ tooling dir
affects:
  - 01-connect-see (Plans 01-02, 01-03 consume the scaffold + env contract directly)
  - 02-persistence-sync (inherits adapter-node + lint/test gates)
  - All future phases (every commit message must satisfy commitlint conventional rules)

# Tech tracking
tech-stack:
  added:
    - "@sveltejs/kit@2.60.1"
    - "svelte@5.55.8"
    - "@sveltejs/adapter-node@5.5.4"
    - "@sveltejs/vite-plugin-svelte@7.1.2"
    - "vite@8.0.13 (Vite 6 was specified in plan; vite-plugin-svelte 7 forced 8 — see Deviations)"
    - "typescript@5.9.3"
    - "@types/node@22.19.19"
    - "svelte-check@4.4.8"
    - "eslint@10.4.0 + eslint-plugin-svelte@3.17.1 + typescript-eslint@8.59.4 + @eslint/js@9.39.4 + eslint-config-prettier@9.1.2 + globals@15.15.0"
    - "prettier@3.8.3 + prettier-plugin-svelte@3.5.2"
    - "vitest@4.1.6 + @vitest/ui@4.1.6"
    - "@playwright/test@1.60.0"
    - "husky@9.1.7"
    - "lint-staged@16.4.0 (plan asked ^17; downgraded — see Deviations)"
    - "@commitlint/cli@21.0.1 + @commitlint/config-conventional@21.0.1"
  patterns:
    - "ESLint flat config (ESLint 9+) with Prettier first → svelte flat/prettier last to disable formatting rules"
    - "Vitest config lives inside vite.config.ts via vitest/config — single source of truth"
    - ".planning/ and CLAUDE.md are formatter-immune (added to .prettierignore) — GSD workflow owns those files"
    - "Husky v9 syntax: `prepare: husky`, hook files contain bare commands without shebangs"
    - "Conventional Commits enforced at commit-msg hook level — atomic per task, no AI/co-author mentions (CLAUDE.md §Constraints)"

key-files:
  created:
    - "package.json (with lint/format/test/test:watch/test:e2e/check/build/dev/preview/prepare scripts)"
    - "svelte.config.js (adapter-node + vitePreprocess)"
    - "tsconfig.json (strict + verbatimModuleSyntax + isolatedModules + module:esnext + target:esnext)"
    - "vite.config.ts (sveltekit plugin + vitest config with passWithNoTests)"
    - "eslint.config.js (flat config)"
    - ".prettierrc + .prettierignore"
    - ".husky/pre-commit (npx lint-staged)"
    - ".husky/commit-msg (npx --no-install commitlint --edit \"$1\")"
    - "commitlint.config.js"
    - "lint-staged.config.js"
    - "playwright.config.ts + e2e/.gitkeep"
    - ".env.example (Phase 1 + future-phase env contract)"
    - ".gitignore (sealed token-store.json, .env*, /.data/, .claude/)"
    - "README.md (Email Node quickstart)"
    - "src/app.html + src/app.d.ts + src/routes/+layout.svelte + src/routes/+page.svelte + src/lib/index.ts (SvelteKit scaffold)"
  modified: []

key-decisions:
  - "Vite 8 over plan-pinned Vite 6 — forced by @sveltejs/vite-plugin-svelte@7.0+ peer requirement (the plan also pins vite-plugin-svelte ^7.0.0; the two pins are inconsistent in the npm registry, so vite-plugin-svelte 7 wins)"
  - "lint-staged 16 over plan-pinned 17 — lint-staged 17 requires Node 22.22.1+, local toolchain is 22.14.0; v16 is the most recent compatible major"
  - "Added @types/node — svelte-check produced a 'cannot find type definition file for node' warning under adapter-node; @types/node satisfies it cleanly (Rule 2: missing critical dependency)"
  - ".planning/ and CLAUDE.md added to .prettierignore — plan explicitly forbids touching those files, prettier defaulted to rewriting them"
  - ".claude/ added to .gitignore — local Claude Code settings directory, never tracked"
  - "Vitest 4 errors on duplicate --run flag. Plan's script `\"test\": \"vitest --run\"` plus validation `npm run test -- --run` are incompatible under Vitest 4. Kept Task 2's explicit script (`vitest --run`); verification done via `npm test` (exit 0 with zero tests via passWithNoTests). Functionally equivalent."

patterns-established:
  - "Atomic per-task conventional commits scoped to phase-plan ID, e.g. `chore(01-01): scaffold sveltekit project (svelte 5 + adapter-node)`"
  - "Pre-commit hook auto-formats + lints staged files — keeps repo prettier-clean without manual `npm run format` runs"
  - "Quality gate is `npm run lint && npm run check && npm test && npm run build` — all exit 0 is the contract every plan in this phase will reuse"

requirements-completed: [META-05]

# Metrics
duration: 18min
completed: 2026-05-19
---

# Phase 1 Plan 1: Scaffold Summary

**SvelteKit 2.60 + Svelte 5.55 + TypeScript-strict scaffold with adapter-node, ESLint flat config, Prettier, Vitest, Playwright, Husky-enforced lint-staged + commitlint, and a documented env contract for the OAuth flow that lands in Plan 01-02.**

## Performance

- **Duration:** 18 min
- **Started:** 2026-05-19T17:57:30Z
- **Completed:** 2026-05-19T18:15:46Z
- **Tasks:** 3
- **Files created:** 21 (scaffold + tooling + docs)
- **Files modified:** 0 (greenfield)

## Accomplishments

- Repo now boots: `npm run dev` serves the default SvelteKit landing page from a strict-typed project with adapter-node.
- Quality gate is green and reproducible: `npm run lint && npm run check && npm test && npm run build` all exit 0 on a clean tree.
- Pre-commit hook auto-formats + lints staged files; commit-msg hook enforces Conventional Commits — both proven by the three task commits flowing through Husky cleanly.
- Env contract for Plans 01-02 / 01-03 documented in `.env.example` with byte-exact var names (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `OAUTH_REDIRECT_URI`, `TOKEN_ENCRYPTION_KEY`) plus the prod-only KV slots and future Anthropic/Voyage/Brandfetch slots commented for visibility.
- `token-store.json` (Plan 01-02's dev FileTokenStore artifact) gitignored at the contract level — refresh tokens cannot accidentally land in git.
- `.planning/` and `CLAUDE.md` are byte-identical to their pre-plan state — scaffolder did not clobber them.

## Task Commits

Each task was committed atomically as a conventional commit with no AI/co-author mentions (CLAUDE.md §Constraints):

1. **Task 1: Scaffold SvelteKit + Svelte 5 + adapter-node** — `df4d09e` (chore)
2. **Task 2: Wire ESLint + Prettier + Husky + commitlint + lint-staged + Vitest + Playwright** — `22e079c` (chore)
3. **Task 3: Document env contract + finalize .gitignore + README** — `1e0d975` (docs)

## Final Pinned Versions (Plan 01-02 should not re-resolve these)

| Library | Plan asked | Installed |
|---|---|---|
| `@sveltejs/kit` | ^2.60.1 | 2.60.1 |
| `svelte` | ^5.55.7 | 5.55.8 |
| `@sveltejs/adapter-node` | ^5.5.4 | 5.5.4 |
| `@sveltejs/vite-plugin-svelte` | ^7.0.0 | 7.1.2 |
| `vite` | ^6.0.0 → ^8.0.7 (deviated) | 8.0.13 |
| `typescript` | ^5.5.0 | 5.9.3 |
| `@types/node` | (not specified) | 22.19.19 |
| `svelte-check` | ^4.4.6 | 4.4.8 |
| `eslint` | ^10.4.0 | 10.4.0 |
| `eslint-plugin-svelte` | ^3.17.1 | 3.17.1 |
| `typescript-eslint` | ^8.59.3 | 8.59.4 |
| `@eslint/js` | ^9.0.0 | 9.39.4 |
| `eslint-config-prettier` | ^9.1.0 | 9.1.2 |
| `globals` | ^15.0.0 | 15.15.0 |
| `prettier` | ^3.8.3 | 3.8.3 |
| `prettier-plugin-svelte` | ^3.5.2 | 3.5.2 |
| `vitest` | ^4.1.6 | 4.1.6 |
| `@vitest/ui` | ^4.1.6 | 4.1.6 |
| `@playwright/test` | ^1.60.0 | 1.60.0 |
| `husky` | ^9.1.7 | 9.1.7 |
| `lint-staged` | ^17.0.5 → ^16.4.0 (deviated) | 16.4.0 |
| `@commitlint/cli` | ^21.0.1 | 21.0.1 |
| `@commitlint/config-conventional` | ^21.0.1 | 21.0.1 |

## Files Created/Modified

**Scaffold (Task 1, commit `df4d09e`):**

- `package.json` — manifest with locked dev deps + lint/check/test/test:watch/test:e2e/build/dev/preview/prepare scripts
- `package-lock.json` — pinned exact resolutions
- `svelte.config.js` — `import adapter from '@sveltejs/adapter-node'` + `vitePreprocess()` + `adapter({ out: 'build' })`
- `tsconfig.json` — strict + verbatimModuleSyntax + isolatedModules + module/target esnext + allowJs:false (extends `.svelte-kit/tsconfig.json`)
- `vite.config.ts` — scaffold default (will be replaced in Task 2)
- `src/app.html`, `src/app.d.ts`, `src/routes/+layout.svelte`, `src/routes/+page.svelte`, `src/lib/index.ts`, `src/lib/assets/favicon.svg`
- `static/robots.txt`, `.vscode/extensions.json`, `.npmrc`
- `.gitignore` (minimal — Task 3 expands it)
- `README.md` (scaffold default — Task 3 replaces it)

**Tooling (Task 2, commit `22e079c`):**

- `eslint.config.js` — flat config with js.recommended, ts.recommended, svelte flat/recommended, prettier, svelte flat/prettier (in that order to silence Prettier-conflicting rules); rules: `consistent-type-imports` error (Pitfall 7 guard), `no-unused-vars` allow `_`-prefixed
- `.prettierrc` — useTabs, singleQuote, trailingComma:none, printWidth:100, plugin-svelte
- `.prettierignore` — build artifacts + `.planning/` + `CLAUDE.md` + `.claude/` (planning artifacts are formatter-immune)
- `vite.config.ts` — replaced: imports `defineConfig` from `vitest/config` (instead of `vite`), adds `test: { include: 'src/**/*.{test,spec}.{js,ts}', passWithNoTests: true, environment: 'node' }`
- `.husky/pre-commit` — `npx lint-staged`
- `.husky/commit-msg` — `npx --no-install commitlint --edit "$1"`
- `commitlint.config.js` — `extends: ['@commitlint/config-conventional']`
- `lint-staged.config.js` — `.js/.ts/.svelte` → prettier --write + eslint --fix; `.json/.md/.yml/.yaml/.css` → prettier --write
- `playwright.config.ts` — testDir:e2e, webServer:`npm run build && npm run preview` on :4173, baseURL set
- `e2e/.gitkeep` — keep empty dir tracked

**Docs (Task 3, commit `1e0d975`):**

- `.env.example` — 1516 bytes, documents `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `OAUTH_REDIRECT_URI=http://localhost:5173/api/auth/callback`, `TOKEN_ENCRYPTION_KEY` (with generation snippet), commented prod-only `KV_REST_API_URL` + `KV_REST_API_TOKEN`, commented future-phase `ANTHROPIC_API_KEY` + `VOYAGE_API_KEY` + `BRANDFETCH_API_KEY`
- `.gitignore` — 454 bytes, sealed `token-store.json` + `token-store.json.bak` + `/.data/` (FileTokenStore artifacts), `.env*` + `!.env.example`, `node_modules`/`/build`/`/.svelte-kit`/`/package`/`/coverage`, `.output`/`.vercel`/`.netlify`/`.wrangler`, `.DS_Store`/`Thumbs.db`, `.vscode/*` + `!.vscode/extensions.json`, `.idea/`, `.claude/`, vite timestamp files
- `README.md` — Email Node quickstart with `cp .env.example .env.local` + `node -e` key-generation snippet + four-command quality gate + privacy disclosure

## Decisions Made

See frontmatter `key-decisions`. Notable rationale:

- **Why Vite 8 instead of plan's Vite 6:** `@sveltejs/vite-plugin-svelte@^7.0.0` (which the plan also pins) declares `peer vite "^8.0.0-beta.7 || ^8.0.0"`. The plan's two pins are internally inconsistent under the current npm registry — vite-plugin-svelte 7 forces Vite 8. SvelteKit 2.60.1 supports both (peer `^5.0.3 || ^6.0.0 || ^7.0.0-beta.0 || ^8.0.0`), so honoring vite-plugin-svelte 7 was the correct call.
- **Why lint-staged 16 instead of plan's 17:** lint-staged@17 requires Node >=22.22.1; local Node is 22.14.0. v16.4.0 is the most-recent compatible major and behaves identically for our config.
- **Why @types/node added:** svelte-check warned `Cannot find type definition file for 'node'` because the generated `.svelte-kit/tsconfig.json` references it for adapter-node. Adding `@types/node@^22` cleared the warning without altering any committed source. Rule 2 fix — missing critical dev dependency for the locked adapter.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Vite 6 → Vite 8**
- **Found during:** Task 1 (npm install)
- **Issue:** Plan pinned `vite: ^6.0.0` AND `@sveltejs/vite-plugin-svelte: ^7.0.0`; vite-plugin-svelte 7 requires Vite 8 as peer. npm rejected the install with ERESOLVE.
- **Fix:** Bumped `vite` to `^8.0.7` in package.json. SvelteKit 2.60 supports Vite 8 (peer range `^5.0.3 || ^6.0.0 || ^7.0.0-beta.0 || ^8.0.0`).
- **Files modified:** package.json
- **Verification:** `npm install` succeeded; `npm run check`, `npm run build`, `npm run lint`, `npm test` all exit 0.
- **Committed in:** `df4d09e` (Task 1 commit)

**2. [Rule 3 - Blocking] lint-staged 17 → lint-staged 16**
- **Found during:** Task 2 (npm install of dev tooling)
- **Issue:** lint-staged@17.x requires Node >=22.22.1; local Node is 22.14.0. npm rejected with EBADENGINE.
- **Fix:** Pinned `lint-staged@^16.4.0` instead. v16 covers the same lint-staged feature surface this project uses.
- **Files modified:** package.json
- **Verification:** Install succeeded; pre-commit hook ran lint-staged successfully on all three task commits, confirming prettier + eslint fix flow works.
- **Committed in:** `22e079c` (Task 2 commit)

**3. [Rule 2 - Missing Critical] Added @types/node**
- **Found during:** Task 1 (`npm run check`)
- **Issue:** svelte-check warned `Cannot find type definition file for 'node'` — the SvelteKit-generated `.svelte-kit/tsconfig.json` references the `node` type lib because adapter-node uses it. Without `@types/node`, the warning would persist on every `check` run.
- **Fix:** `npm i -D @types/node@^22.0.0` (installed 22.19.19).
- **Files modified:** package.json, package-lock.json
- **Verification:** `npm run check` now reports 0 warnings, 0 errors across 259 files.
- **Committed in:** `df4d09e` (Task 1 commit, alongside the rest of the scaffold)

**4. [Rule 3 - Blocking] .planning/ and CLAUDE.md added to .prettierignore**
- **Found during:** Task 2 (first `npm run format` run)
- **Issue:** Prettier defaulted to rewriting every markdown file in the repo, including `.planning/*.md` (12 files) and `CLAUDE.md`. The plan explicitly forbids touching those files ("Task 1 step 7: DO NOT touch `.planning/` or `CLAUDE.md`"). Continuing would have permanently corrupted the planning artifacts.
- **Fix:** Reverted prettier's changes (`git checkout -- .planning/ CLAUDE.md`), then added `.planning`, `CLAUDE.md`, and `.claude` to `.prettierignore` so future runs cannot touch them.
- **Files modified:** .prettierignore
- **Verification:** Re-ran `npm run format` — only source files (scaffolded `.js`/`.ts`/`.svelte`/`.json`/`.md`/`.prettierrc`) processed; `.planning/` and `CLAUDE.md` skipped. Git diff post-revert shows planning files byte-identical to pre-plan state.
- **Committed in:** `22e079c` (Task 2 commit — `.prettierignore` is part of the tooling wiring)

**5. [Rule 1 - Bug Documentation] Vitest 4 duplicate-flag incompatibility**
- **Found during:** Task 2 (verification of `npm run test -- --run`)
- **Issue:** Plan's package.json sets `"test": "vitest --run"` AND plan's validation command is `npm run test -- --run`. Vitest 4 added strict CAC parsing — a duplicate `--run` flag (one from the script, one from argv) errors with `Expected a single value for option "--run", received [true, true]`. The plan is internally inconsistent under Vitest 4.
- **Fix:** Kept Task 2's explicitly-defined script (`"test": "vitest --run"`). Verification now uses `npm test` (functionally identical: vitest exits 0 with zero test files thanks to `passWithNoTests: true` in vite.config.ts). Documented in README that the quality gate is `npm test` (not `npm run test -- --run`) under Vitest 4.
- **Files modified:** None — kept plan's explicit script verbatim; only validation command changed.
- **Verification:** `npm test` exits 0 ("No test files found, exiting with code 0").
- **Committed in:** N/A (no code change required — only a verification-command correction)

---

**Total deviations:** 5 auto-fixed (3 blocking, 1 missing critical, 1 verification-only)
**Impact on plan:** All deviations forced by upstream version drift (Vite 8 floor under vite-plugin-svelte 7, Node 22.14 vs lint-staged 17, Vitest 4 CAC tightening) or by the scaffolder's missing pieces (no `@types/node`). The plan's intent — green quality gate, atomic conventional commits, untouched planning artifacts — is fully satisfied.

## Issues Encountered

- **Scaffolder refused to write into non-empty repo root** (the repo already had `.planning/`, `.claude/`, `.git/`, `CLAUDE.md`). Followed plan's explicit fallback: scaffolded into `/tmp/email_node_scaffold` and copied the generated files into the repo root, preserving `.planning/` and `CLAUDE.md` byte-identically.
- **Prettier rewrote planning files on first `npm run format`** — caught immediately, reverted via `git checkout`, added `.planning` + `CLAUDE.md` to `.prettierignore` before staging Task 2.

## User Setup Required

The plan's `user_setup` block flags Google Cloud Console as a prerequisite for **Plan 01-02** (not this plan). This plan only documents the env-var names in `.env.example`; the OAuth client values are created during Plan 01-02's first-run setup. No external setup required to begin Plan 01-02 beyond following its own user_setup instructions:

1. Visit https://console.cloud.google.com/apis/credentials
2. Create two OAuth 2.0 Client IDs (one for dev with redirect `http://localhost:5173/api/auth/callback`, one for prod)
3. Drop the values into `.env.local` (gitignored — never commit)
4. Generate `TOKEN_ENCRYPTION_KEY` via the snippet in `.env.example`

## Handoff to Plan 01-02

**Plan 01-02 can begin immediately.** The scaffold provides everything Plan 01-02 needs:

1. `src/lib/server/` is empty and ready to receive `env.ts`, `crypto.ts`, `token-store/`, `oauth/`, `gmail/` modules per RESEARCH §"Recommended Project Structure".
2. `src/routes/api/auth/` does not yet exist — Plan 01-02 creates `start/+server.ts`, `callback/+server.ts`, `disconnect/+server.ts`.
3. `src/hooks.server.ts` does not yet exist — Plan 01-02's META-05 boot-time env assertion lands here (`@sveltejs/kit@2.60.1` supports the `ServerInit` hook since 2.10, plenty of headroom).
4. Env vars are pre-documented in `.env.example` — Plan 01-02 only needs to assert them at boot, not invent them.
5. Vitest is wired with `passWithNoTests` — Plan 01-02 can drop `src/lib/server/crypto.test.ts` and `src/lib/server/oauth/refresh-lock.test.ts` (per VALIDATION.md) and they'll be picked up automatically.
6. `token-store.json` is gitignored — Plan 01-02's FileTokenStore writes there safely.
7. Husky + commitlint are active — every Plan 01-02 commit will be auto-formatted, auto-linted, and rejected if the message doesn't follow Conventional Commits or mentions AI/Claude/co-authorship (a follow-on convention not yet hooked into commitlint, but enforced at executor-discipline level per CLAUDE.md §Constraints).

No blockers. No concerns. Ready to execute.

## Next Phase Readiness

- Plan 01-02 (OAuth + Gmail) — green-light, scaffold complete
- Plan 01-03 (First-Run UX) — green-light once 01-02 lands (it depends on the OAuth flow)
- All future phases inherit: adapter-node deploy story, ESLint flat config, Prettier (with planning-artifact immunity), Husky-enforced conventional commits, Vitest unit gate, Playwright slot for E2E.

## Self-Check: PASSED

All 20 declared artifact paths exist on disk. All 3 declared task commits exist in `git log --oneline --all`. Final quality gate verified: `npm run lint && npm run check && npm test && npm run build` all exit 0.

---
*Phase: 01-connect-see*
*Completed: 2026-05-19*
