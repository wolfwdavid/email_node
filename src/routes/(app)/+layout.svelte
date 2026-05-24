<script lang="ts">
	import type { Snippet } from 'svelte';
	import { onMount } from 'svelte';
	import HeaderAccount from '$lib/components/HeaderAccount.svelte';
	import SyncChip from '$lib/components/SyncChip.svelte';
	import { resolve } from '$app/paths';

	interface PageData {
		accountEmail: string;
	}
	let { data, children }: { data: PageData; children?: Snippet } = $props();

	// E2E test bootstrap: when window.location.search contains ?e2e=1, start
	// the MSW browser worker so Gmail API URLs (and the /api proxy routes
	// the state machine fetches) are mocked BEFORE the Universe page's
	// onMount fires. SvelteKit guarantees parent-layout onMount before
	// child-page onMount, which gives the worker time to install.
	onMount(async () => {
		if (
			typeof window !== 'undefined' &&
			new URLSearchParams(window.location.search).get('e2e') === '1'
		) {
			const { worker } = await import('../../mocks/browser');
			await worker.start({ onUnhandledRequest: 'bypass' });
		}
	});
</script>

<header class="app-header">
	<a href={resolve('/universe')} class="title">Email Node</a>
	<div class="header-right">
		<SyncChip />
		<HeaderAccount accountEmail={data.accountEmail} />
	</div>
</header>

<main class="app-main">
	{@render children?.()}
</main>

<style>
	.app-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 0.75rem 1.5rem;
		border-bottom: 1px solid #1f1f23;
		background: #0e0e10;
		position: sticky;
		top: 0;
		z-index: 1;
	}
	.title {
		color: #e8e8e8;
		text-decoration: none;
		font-weight: 600;
		font-size: 1rem;
	}
	.header-right {
		display: inline-flex;
		align-items: center;
		gap: 0.75rem;
	}
	.app-main {
		max-width: 720px;
		margin: 0 auto;
		padding: 1.5rem;
	}
</style>
