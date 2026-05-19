<script lang="ts">
	import ThreadList from '$lib/components/ThreadList.svelte';
	import { navigating } from '$app/state';
	import { resolve } from '$app/paths';

	interface Row {
		threadId: string;
		from: string;
		subject: string;
		relativeDate: string;
	}
	type Data = { status: 'ok'; rows: Row[] } | { status: 'error'; message: string; rows: Row[] };

	let { data }: { data: Data } = $props();
	let isNavigating = $derived(Boolean(navigating.from));
</script>

{#if isNavigating}
	<div class="loading">
		<p>Loading recent threads…</p>
		<ol class="skeletons" aria-hidden="true">
			{#each Array(6) as _, i (i)}
				<li>
					<div class="sk line-1"></div>
					<div class="sk line-2"></div>
				</li>
			{/each}
		</ol>
	</div>
{:else if data.status === 'error'}
	<div class="error" role="alert">
		<p>Couldn’t load your threads.</p>
		<p class="err-detail">{data.message}</p>
		<a class="retry" href={resolve('/universe')}>Retry</a>
	</div>
{:else}
	<ThreadList rows={data.rows} />
{/if}

<style>
	.loading p {
		color: #9a9a9e;
	}
	.skeletons {
		list-style: none;
		padding: 0;
		margin: 1rem 0 0 0;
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
	.error {
		padding: 2rem 0;
		color: #ffb4b4;
	}
	.err-detail {
		color: #9a9a9e;
		font-size: 0.9rem;
	}
	.retry {
		display: inline-block;
		margin-top: 0.5rem;
	}
</style>
