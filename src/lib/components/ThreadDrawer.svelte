<script lang="ts">
	import { onMount } from 'svelte';
	import SvelteVirtualList from '@humanspeak/svelte-virtual-list';
	import DrawerRow from './DrawerRow.svelte';
	import { domainThreads } from '$lib/db/stores';
	import type { MessageRow } from '$lib/db/schema';

	interface Props {
		domain: string;
		onClose: () => void;
	}
	let { domain, onClose }: Props = $props();

	// Re-create the liveQuery wrapper if the parent passes a different domain.
	const threads = $derived(domainThreads(domain));

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onClose();
		};
		document.addEventListener('keydown', onKey);
		return () => document.removeEventListener('keydown', onKey);
	});
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="backdrop" onclick={onClose}>
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
	<aside
		class="drawer"
		data-testid="drawer"
		role="dialog"
		aria-modal="true"
		aria-label={`Threads from ${domain}`}
		onclick={(e) => e.stopPropagation()}
	>
		<header class="header">
			<h2 class="title">{domain}</h2>
			<button
				type="button"
				class="close"
				data-testid="drawer-close"
				aria-label="Close"
				onclick={onClose}>×</button
			>
		</header>
		<div class="body">
			{#if threads.current === undefined}
				<p class="loading">Loading…</p>
			{:else if threads.current.length === 0}
				<p class="empty">No threads for this sender.</p>
			{:else}
				<SvelteVirtualList items={threads.current}>
					{#snippet renderItem(row: MessageRow)}
						<DrawerRow {row} />
					{/snippet}
				</SvelteVirtualList>
			{/if}
		</div>
	</aside>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		z-index: 11;
	}
	.drawer {
		position: fixed;
		top: 0;
		right: 0;
		height: 100vh;
		width: 440px;
		max-width: 90vw;
		background: #1a1a1d;
		border-left: 1px solid #2a2a2e;
		box-shadow: -8px 0 24px rgba(0, 0, 0, 0.4);
		display: flex;
		flex-direction: column;
	}
	.header {
		padding: 1rem 1rem 0.75rem 1rem;
		border-bottom: 1px solid #2a2a2e;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.title {
		font-size: 1rem;
		margin: 0;
		color: #e8e8e8;
	}
	.close {
		background: none;
		border: none;
		color: #9a9a9e;
		font-size: 1.4rem;
		cursor: pointer;
		line-height: 1;
	}
	.body {
		flex: 1;
		overflow-y: auto;
		padding: 0.5rem 1rem;
	}
	.loading,
	.empty {
		color: #9a9a9e;
		font-size: 0.9rem;
		padding: 1rem 0;
	}
</style>
