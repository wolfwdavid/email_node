---
status: partial
phase: 01-connect-see
source: [01-VERIFICATION.md]
started: 2026-05-19T19:30:00Z
updated: 2026-05-19T19:30:00Z
---

## Current Test

[awaiting human testing]

## Tests

### 1. Live OAuth round-trip against real Google
expected: From `/` with `.env.local` populated, tick the privacy checkbox, click Connect Gmail, complete Google consent, land at `/universe` with up to 50 threads rendered. Verify `./.data/token-store.json` exists and the stored value is `iv.tag.ct` base64 (not plain JSON).
result: [pending]

### 2. AUTH-02 transparent refresh
expected: Wait >1 hour after auth, reload `/universe`, expect no re-login prompt; the access token refreshes server-side via the single-flight map.
result: [pending]

### 3. AUTH-02 invalid_grant recovery
expected: Manually corrupt one byte in `./.data/token-store.json`, reload `/universe`, expect a redirect to `/reconnect` with the verbatim D-11 banner ("Your Gmail session expired. Unverified Google apps require a reconnect every ~7 days — this is expected.").
result: [pending]

### 4. AUTH-03 disconnect revokes at Google
expected: Click Disconnect in the header, confirm the D-10 modal, land back at `/`. Visit https://myaccount.google.com/permissions and confirm "Email Node" is no longer listed.
result: [pending]

### 5. AUTH-01 live thread list
expected: `/universe` shows up to 50 of the owner's most-recent inbox threads with from + subject + relative date. Click any row and confirm it opens `https://mail.google.com/mail/u/0/#inbox/<threadId>` in a new tab.
result: [pending]

### 6. META-05 boot-time hostname mismatch
expected: Edit `.env.local` to set `OAUTH_REDIRECT_URI=http://example.com/api/auth/callback`, run `npm run dev`. Expect a non-zero exit with `[boot] DEV expects localhost redirect; got host=example.com`.
result: [pending]

### 7. META-05 dev/prod OAuth client split
expected: Verifiable after Phase 6 prod deploy: production Vercel env holds a different `GOOGLE_OAUTH_CLIENT_ID` + `OAUTH_REDIRECT_URI` than `.env.local`. Phase 1 cannot prove this without the deployment.
result: [pending]

## Summary

total: 7
passed: 0
issues: 0
pending: 7
skipped: 0
blocked: 0

## Gaps
