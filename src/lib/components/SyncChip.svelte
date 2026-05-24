<script lang="ts">
	import { onMount } from 'svelte';
	import { liveQuery } from 'dexie';
	import { syncStateStore, recentErrors } from '$lib/db/stores';
	import { db } from '$lib/db/schema';
	import { backoff, type BackoffState } from '$lib/sync/backoff';
	import { relativeDate } from '$lib/utils/relativeDate';
	import ErrorFlyout from './ErrorFlyout.svelte';

	const syncState = syncStateStore();
	// `errors` (recentErrors(20)) feeds the flyout list — capped at 20 for display.
	// WARNING 11 — `totalErrorCount` is a SEPARATE live count over the WHOLE errors
	// table so the chip badge reflects the true count, not the capped recentErrors(20).
	const errors = recentErrors(20);
	let totalErrorCount = $state(0);

	let backoffState = $state<BackoffState>({ status: 'idle' });
	let countdown = $state(0);
	let flyoutOpen = $state(false);
	let now = $state(Date.now());

	let countdownInterval: ReturnType<typeof setInterval> | null = null;
	let freshnessInterval: ReturnType<typeof setInterval> | null = null;

	// WARNING 11 — uncapped error count for the badge.
	$effect(() => {
		const sub = liveQuery(() => db.errors.count()).subscribe((n) => {
			totalErrorCount = (n as number | undefined) ?? 0;
		});
		return () => sub.unsubscribe();
	});

	onMount(() => {
		const unsub = backoff.subscribe((s) => {
			backoffState = s;
			if (s.status === 'backing_off') {
				if (countdownInterval) clearInterval(countdownInterval);
				countdownInterval = setInterval(() => {
					countdown = Math.max(0, Math.ceil((s.retryAt - Date.now()) / 1000));
				}, 250);
				countdown = Math.max(0, Math.ceil((s.retryAt - Date.now()) / 1000));
			} else {
				if (countdownInterval) {
					clearInterval(countdownInterval);
					countdownInterval = null;
				}
				countdown = 0;
			}
		});

		// Re-render the "Nm ago" text every 30s for the live state.
		freshnessInterval = setInterval(() => {
			now = Date.now();
		}, 30_000);

		return () => {
			unsub();
			if (countdownInterval) clearInterval(countdownInterval);
			if (freshnessInterval) clearInterval(freshnessInterval);
		};
	});

	const phase = $derived(syncState.current?.phase ?? 'idle');
	const recentDone = $derived(syncState.current?.recentDone ?? 0);
	const recentTotal = $derived(syncState.current?.recentTotal);
	const lastPoll = $derived(syncState.current?.lastSuccessfulPollAt ?? null);
	const errorCount = $derived(totalErrorCount);

	// Plan 02-04 — SYNC-07 history-expired surface (D-04). The chip's
	// "↻ history expired · re-syncing last 30 days" state is driven by the
	// most-recent error log entry rather than a schema flag (keeps the Dexie
	// schema at v1; Phase 3 owns the v2 bump). When the fallback recovery
	// finishes and the state machine transitions back to `live`, this branch
	// stops matching naturally because phase !== 'fetching_recent'.
	const isHistoryFallback = $derived(
		phase === 'fetching_recent' && (errors.current ?? [])[0]?.kind === 'history_fallback'
	);

	const activeWarning = $derived(backoffState.status === 'backing_off' || isHistoryFallback);

	// WARNING 8 — D-02 "honest counts" with comma separators per locale.
	const chipText = $derived.by(() => {
		if (backoffState.status === 'backing_off') {
			return `⚠ rate limited · retrying in ${countdown}s`;
		}
		if (isHistoryFallback) {
			return '↻ history expired · re-syncing last 30 days';
		}
		if (phase === 'idle') return '';
		const totalStr =
			recentTotal !== null && recentTotal !== undefined ? recentTotal.toLocaleString() : '?';
		if (phase === 'fetching_recent') {
			return `syncing recent · ${recentDone.toLocaleString()} / ${totalStr}`;
		}
		if (phase === 'fetching_history') {
			return `catching up · ${recentDone.toLocaleString()} / ${totalStr}`;
		}
		if (phase === 'live' && lastPoll) {
			return `✓ up to date · ${relativeDate(new Date(lastPoll), new Date(now))}`;
		}
		return '';
	});

	const accentClass = $derived(activeWarning ? 'amber' : 'muted');
</script>

<div class="chip-wrapper">
	<button
		type="button"
		class="chip {accentClass}"
		data-testid="sync-chip"
		onclick={() => (flyoutOpen = !flyoutOpen)}
	>
		<span class="dot" aria-hidden="true"></span>
		{#if chipText}
			<span class="text">{chipText}</span>
		{/if}
		{#if !activeWarning && errorCount > 0}
			<span class="badge" data-testid="chip-badge">{errorCount}</span>
		{/if}
	</button>
	{#if flyoutOpen}
		<ErrorFlyout errors={errors.current ?? []} onClose={() => (flyoutOpen = false)} />
	{/if}
</div>

<style>
	.chip-wrapper {
		position: relative;
	}
	.chip {
		background: none;
		border: 1px solid #2a2a2e;
		color: #9a9a9e;
		font-size: 0.85rem;
		padding: 0.3rem 0.7rem;
		border-radius: 999px;
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		cursor: pointer;
	}
	.chip.amber {
		border-color: #cca352;
		color: #ffd591;
	}
	.dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: currentColor;
		opacity: 0.7;
	}
	.badge {
		background: #2a2a2e;
		color: #e8e8e8;
		border-radius: 999px;
		font-size: 0.7rem;
		padding: 0.05rem 0.4rem;
	}
</style>
