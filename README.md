# Email Node

Your Gmail inbox as a 3D universe.

Single-user web app. SvelteKit + Threlte + Gmail API + Claude API.
See `.planning/PROJECT.md` for the vision and `.planning/ROADMAP.md` for the build plan.

## Quickstart (dev)

```bash
# 1. Install
npm install

# 2. Configure env
cp .env.example .env.local
#   Fill in GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET from
#   https://console.cloud.google.com/apis/credentials (create a DEV
#   OAuth client with redirect http://localhost:5173/api/auth/callback).
#
#   Generate TOKEN_ENCRYPTION_KEY:
#     node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"

# 3. Run
npm run dev
```

## Quality gates

```bash
npm run lint              # prettier --check + eslint
npm run check             # svelte-check
npm run test -- --run     # vitest (passes with zero tests in Phase 1)
npm run build             # adapter-node production build
```

All four must exit 0 before any commit lands (enforced by Husky pre-commit).

## Privacy

Email metadata (subject + first 200 characters of each thread) is sent to Anthropic
for clustering. Full email bodies stay local and are only sent on explicit "Summarize"
click. The in-app disclosure on first connect covers the full data flow.
