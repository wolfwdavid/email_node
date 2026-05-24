<script lang="ts">
	import type { Snippet } from 'svelte';
	import HeaderAccount from '$lib/components/HeaderAccount.svelte';
	import SyncChip from '$lib/components/SyncChip.svelte';
	import { resolve } from '$app/paths';

	interface PageData {
		accountEmail: string;
	}
	let { data, children }: { data: PageData; children?: Snippet } = $props();

	// E2E browser-worker bootstrap is co-located with its consumer in
	// (app)/universe/+page.svelte (universe's onMount starts the worker
	// before the state machine fetches). The layout sees a SyncChip live
	// query but that reads from Dexie, not the network, so no MSW needed here.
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
