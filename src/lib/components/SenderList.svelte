<script lang="ts">
	import SvelteVirtualList from '@humanspeak/svelte-virtual-list';
	import SenderRow from './SenderRow.svelte';
	import { senderGroups, type SenderGroup } from '$lib/db/stores';

	interface Props {
		onSelectDomain: (domain: string) => void;
	}
	let { onSelectDomain }: Props = $props();

	const groups = senderGroups();
</script>

{#if groups.current === undefined}
	<ol class="skeletons" aria-hidden="true">
		{#each Array(6) as _, i (i)}
			<li>
				<div class="sk line-1"></div>
				<div class="sk line-2"></div>
			</li>
		{/each}
	</ol>
{:else if groups.current.length === 0}
	<p class="empty">No threads in your inbox yet.</p>
{:else}
	<div class="list">
		<SvelteVirtualList items={groups.current}>
			{#snippet renderItem(group: SenderGroup)}
				<SenderRow {group} onClick={onSelectDomain} />
			{/snippet}
		</SvelteVirtualList>
	</div>
{/if}

<style>
	.list {
		/* SvelteVirtualList needs a constrained height to virtualize.
		   Subtract the slim-header (about 64px) and main padding (about 48px). */
		height: calc(100vh - 112px);
	}
	.skeletons {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.skeletons li {
		padding: 0.85rem 0;
		border-bottom: 1px solid #1f1f23;
	}
	.sk {
		background: #1a1a1d;
		border-radius: 4px;
		height: 0.8rem;
		animation: pulse 1.4s ease-in-out infinite;
	}
	.sk.line-1 {
		width: 60%;
		margin-bottom: 0.4rem;
	}
	.sk.line-2 {
		width: 85%;
	}
	@keyframes pulse {
		0%,
		100% {
			opacity: 0.6;
		}
		50% {
			opacity: 1;
		}
	}
	.empty {
		color: #9a9a9e;
		padding: 2rem 0;
	}
</style>
