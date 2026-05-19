<script lang="ts">
	import PrivacyDisclosure from '$lib/components/PrivacyDisclosure.svelte';
	import { untrack } from 'svelte';

	interface Data {
		priorAccepted: boolean;
		lastAccountEmail: string | null;
	}
	let { data }: { data: Data } = $props();

	// Initialize from server-loaded prior-acceptance state. `data` is a snapshot
	// of the server load result; in this page it does not change after mount.
	// `untrack` keeps Svelte from warning about reading $props inside $state init.
	let accepted = $state<boolean>(untrack(() => data.priorAccepted));
</script>

<div class="reconnect-banner" role="status">
	Your Gmail session expired. Unverified Google apps require a reconnect every ~7 days — this is
	expected.
	{#if data.lastAccountEmail}
		<span class="last-account">(Previously connected: {data.lastAccountEmail})</span>
	{/if}
</div>

<form method="POST" action="?/accept">
	{#if data.priorAccepted}
		<input type="hidden" name="prior_accepted" value="1" />
		<p class="prior-note">
			You previously accepted the privacy disclosure on this account. Reconnecting will reuse that
			acceptance.
		</p>
	{:else}
		<PrivacyDisclosure {accepted} onToggle={(next) => (accepted = next)} />
	{/if}
	<button type="submit" disabled={!data.priorAccepted && !accepted}>Reconnect Gmail</button>
</form>

<style>
	.reconnect-banner {
		padding: 0.75rem 1rem;
		background: #1a2a3a;
		color: #b4d4ff;
		border: 1px solid #2a4a5a;
		border-radius: 6px;
		margin-bottom: 1.5rem;
		font-size: 0.9rem;
		line-height: 1.45;
	}
	.last-account {
		display: block;
		margin-top: 0.4rem;
		color: #9a9a9e;
		font-size: 0.85rem;
	}
	.prior-note {
		color: #d0d0d4;
		margin-bottom: 1.5rem;
		line-height: 1.45;
	}
	button {
		width: 100%;
		padding: 0.75rem 1rem;
		background: #8ab4ff;
		color: #0e0e10;
		border: none;
		border-radius: 6px;
		font-weight: 600;
		font-size: 1rem;
	}
	button:not(:disabled):hover {
		background: #a3c5ff;
	}
</style>
