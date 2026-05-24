<script lang="ts">
	import { onMount } from 'svelte';
	import { db, type ErrorRow } from '$lib/db/schema';

	interface Props {
		errors: ErrorRow[];
		onClose: () => void;
	}
	let { errors, onClose }: Props = $props();

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') onClose();
		};
		document.addEventListener('keydown', onKey);
		return () => document.removeEventListener('keydown', onKey);
	});

	async function copyAsJson() {
		const all = await db.errors.orderBy('ts').reverse().toArray();
		await navigator.clipboard.writeText(JSON.stringify(all, null, 2));
	}
</script>

<div class="flyout" data-testid="error-flyout" role="dialog" aria-label="Error log">
	<div class="header">
		<span>Recent errors ({errors.length})</span>
		<button type="button" class="copy" data-testid="copy-json-btn" onclick={copyAsJson}>
			Copy as JSON
		</button>
		<button type="button" class="close" aria-label="Close" onclick={onClose}>×</button>
	</div>
	{#if errors.length === 0}
		<p class="empty">No errors logged.</p>
	{:else}
		<ol class="errors">
			{#each errors as e (e.id)}
				<li>
					<span class="ts">{new Date(e.ts).toLocaleTimeString()}</span>
					<span class="kind {e.severity}">{e.kind}</span>
					<span class="msg">{e.message}</span>
				</li>
			{/each}
		</ol>
	{/if}
</div>

<style>
	.flyout {
		position: absolute;
		right: 0;
		top: calc(100% + 8px);
		background: #1a1a1d;
		border: 1px solid #2a2a2e;
		border-radius: 8px;
		padding: 0.8rem;
		min-width: 360px;
		max-height: 420px;
		overflow-y: auto;
		z-index: 12;
	}
	.header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
		font-size: 0.85rem;
		color: #9a9a9e;
	}
	.copy {
		background: #2a2a2e;
		border: none;
		color: #e8e8e8;
		font-size: 0.8rem;
		padding: 0.25rem 0.6rem;
		border-radius: 6px;
		cursor: pointer;
	}
	.close {
		background: none;
		border: none;
		color: #9a9a9e;
		font-size: 1.2rem;
		cursor: pointer;
	}
	.errors {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.errors li {
		display: grid;
		grid-template-columns: 4rem 6rem 1fr;
		gap: 0.5rem;
		padding: 0.3rem 0;
		border-bottom: 1px solid #2a2a2e;
		font-size: 0.82rem;
	}
	.kind.warn {
		color: #ffd591;
	}
	.kind.error {
		color: #ffb4b4;
	}
	.empty {
		color: #9a9a9e;
		font-size: 0.85rem;
	}
</style>
