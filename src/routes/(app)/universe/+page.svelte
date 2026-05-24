<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import SenderList from '$lib/components/SenderList.svelte';
	import ThreadDrawer from '$lib/components/ThreadDrawer.svelte';
	import { bootSyncStateMachine, stopSyncStateMachine } from '$lib/sync/state-machine';

	let openDomain: string | null = $state(null);
	let bootError: string | null = $state(null);

	onMount(async () => {
		try {
			// E2E mode — start the MSW browser worker BEFORE the state machine
			// fetches anything. SvelteKit module-load order doesn't guarantee the
			// layout's top-level script runs first under all hydration paths, so
			// we co-locate the worker bootstrap with the consumer.
			if (
				typeof window !== 'undefined' &&
				new URLSearchParams(window.location.search).get('e2e') === '1'
			) {
				const { worker } = await import('../../../mocks/browser');
				await worker.start({ onUnhandledRequest: 'bypass' });
				// Plan 02-04 — expose the Dexie singleton + the incremental-poll
				// runner under test mode so E2E tests can seed state and trigger
				// a poll synchronously (history-expired fallback chip test).
				const { db } = await import('$lib/db/schema');
				const incrementalPoll = await import('$lib/sync/incremental-poll');
				(window as unknown as { __emailNodeDb: typeof db }).__emailNodeDb = db;
				(
					window as unknown as { __emailNodeRunIncrementalPoll: () => Promise<void> }
				).__emailNodeRunIncrementalPoll = incrementalPoll.runIncrementalPoll;
			}

			// BLOCKER 7 Option B — bootSyncStateMachine takes NO args. Auth is server-side
			// via event.locals.accountEmail (cookie session). If unauthenticated, the
			// proxy routes return 401 and the state machine bails out gracefully.
			await bootSyncStateMachine();
		} catch (err) {
			bootError = err instanceof Error ? err.message : 'Unknown error';
		}
	});

	onDestroy(() => {
		stopSyncStateMachine();
	});
</script>

{#if bootError}
	<div class="error" role="alert">
		<p>Couldn’t start sync.</p>
		<p class="err-detail">{bootError}</p>
		<button type="button" onclick={() => location.reload()}>Retry</button>
	</div>
{:else}
	<SenderList onSelectDomain={(d) => (openDomain = d)} />
	{#if openDomain}
		<ThreadDrawer domain={openDomain} onClose={() => (openDomain = null)} />
	{/if}
{/if}

<style>
	.error {
		padding: 2rem 0;
		color: #ffb4b4;
	}
	.err-detail {
		color: #9a9a9e;
		font-size: 0.9rem;
	}
</style>
