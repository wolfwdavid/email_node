import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	webServer: {
		command: 'npm run build && npm run preview',
		port: 4173,
		reuseExistingServer: !process.env.CI,
		env: {
			PLAYWRIGHT: '1',
			// Test-only env values; satisfy hooks.server.ts assertEnv()
			// without surfacing real credentials. Tokens are never used because
			// the MSW browser worker intercepts all Gmail API calls and the
			// e2e_account cookie bypass skips real auth.
			GOOGLE_OAUTH_CLIENT_ID: 'e2e-client-id',
			GOOGLE_OAUTH_CLIENT_SECRET: 'e2e-client-secret',
			OAUTH_REDIRECT_URI: 'http://localhost:4173/api/auth/callback',
			// 32 bytes of zeros, base64.
			TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
		}
	},
	use: { baseURL: 'http://localhost:4173' }
});
