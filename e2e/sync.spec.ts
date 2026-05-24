import { test, expect } from '@playwright/test';

/**
 * Sync E2E suite. Uses MSW's service worker in the browser to mock Gmail API
 * URLs and the in-app /api proxy routes. The worker is loaded by
 * (app)/+layout.svelte when window.location.search contains "?e2e=1".
 *
 * Auth is bypassed via the `e2e_account` cookie that hooks.server.ts picks
 * up when PLAYWRIGHT=1 is set in the webServer env.
 */

test.beforeEach(async ({ context }) => {
	await context.addCookies([
		{
			name: 'e2e_account',
			value: 'mkarurosun@gmail.com',
			domain: 'localhost',
			path: '/'
		}
	]);
});

// BLOCKER 1 — title contains "first render within 5s" so 02-VALIDATION.md's
// `npm run test:e2e -- --grep "first render"` matches.
test('first render within 5s', async ({ page }) => {
	await page.goto('/universe?e2e=1');
	const firstRow = page.locator('[data-testid="sender-row"]').first();
	await expect(firstRow).toBeVisible({ timeout: 5000 });
});

test('drawer — click sender row opens drawer with that domain’s threads', async ({ page }) => {
	await page.goto('/universe?e2e=1');
	const firstRow = page.locator('[data-testid="sender-row"]').first();
	await expect(firstRow).toBeVisible({ timeout: 5000 });
	await firstRow.click();
	const drawer = page.locator('[data-testid="drawer"]');
	await expect(drawer).toBeVisible();
	await expect(page.locator('[data-testid="drawer-row"]').first()).toBeVisible();
});

test('drawer — Escape closes', async ({ page }) => {
	await page.goto('/universe?e2e=1');
	await page.locator('[data-testid="sender-row"]').first().click();
	await expect(page.locator('[data-testid="drawer"]')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('[data-testid="drawer"]')).toBeHidden();
});

test('drawer — backdrop click closes', async ({ page }) => {
	await page.goto('/universe?e2e=1');
	await page.locator('[data-testid="sender-row"]').first().click();
	const drawer = page.locator('[data-testid="drawer"]');
	await expect(drawer).toBeVisible();
	// Drawer width is 440px; click in the top-left corner of the page (outside).
	await page.mouse.click(50, 50);
	await expect(drawer).toBeHidden();
});

test('error flyout — chip click opens flyout with Copy-as-JSON', async ({ page }) => {
	await page.goto('/universe?e2e=1');
	// Wait for at least one row so we know the chip mounted and state is settled.
	await expect(page.locator('[data-testid="sender-row"]').first()).toBeVisible({ timeout: 5000 });
	await page.locator('[data-testid="sync-chip"]').click();
	await expect(page.locator('[data-testid="error-flyout"]')).toBeVisible();
	await expect(page.locator('[data-testid="copy-json-btn"]')).toBeVisible();
});

// Plan 02-04 — SYNC-07 fallback chip surface (D-04).
// Seed Dexie with phase=live + an expired historyId, trigger a poll via the
// test-mode hook on window, then assert the chip text flips to the
// "history expired · re-syncing last 30 days" copy.
test('chip — shows "history expired" state when fallback triggers', async ({ page }) => {
	await page.goto('/universe?e2e=1');
	// Wait for the page to fully boot — the test-mode hook attaches the db and
	// runIncrementalPoll helpers in onMount.
	await expect(page.locator('[data-testid="sender-row"]').first()).toBeVisible({ timeout: 5000 });

	await page.evaluate(async () => {
		const win = window as unknown as {
			__emailNodeDb: { syncState: { put: (row: unknown) => Promise<unknown> } };
		};
		await win.__emailNodeDb.syncState.put({
			id: 1,
			phase: 'live',
			historyId: 'expired_id',
			recentPageToken: null,
			recentDone: 0,
			recentTotal: null,
			historyPageToken: null,
			historyDone: 0,
			historyTotal: null,
			lastSuccessfulPollAt: null,
			lastAttemptedAt: null
		});
	});

	await page.evaluate(async () => {
		const win = window as unknown as { __emailNodeRunIncrementalPoll: () => Promise<void> };
		await win.__emailNodeRunIncrementalPoll();
	});

	await expect(page.locator('[data-testid="sync-chip"]')).toContainText(
		/history expired|re-syncing/,
		{ timeout: 5000 }
	);
});
