# Email Node

Your Gmail inbox as a 3D universe — that is the goal; the 3D view is not built yet.

Single-user web app. SvelteKit + Gmail API.

Implemented so far: Gmail OAuth connect and disconnect, inbox sync into the browser's IndexedDB,
and a sender list with a per-sender thread drawer.

Planned (not built, no dependency installed yet):

- Threlte 3D scene
- Topic clustering and on-demand thread summaries via the Anthropic API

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
npm run test -- --run     # vitest
npm run build             # adapter-node production build
```

All four should exit 0 before any commit lands (the Husky pre-commit hook runs prettier and eslint on staged files).

## Privacy

Today nothing is sent to Anthropic: clustering and "Summarize" are not built, and synced mail
is cached in this browser's IndexedDB. The planned design, which the in-app disclosure on
first connect already describes, is to send email metadata (subject + first 200 characters
of each thread) to Anthropic for clustering, and full email bodies only on explicit
"Summarize" click.
