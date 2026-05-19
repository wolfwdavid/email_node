<script lang="ts">
	import DisconnectModal from './DisconnectModal.svelte';

	interface Props {
		accountEmail: string;
	}
	let { accountEmail }: Props = $props();

	let modalOpen = $state(false);
</script>

<span class="account">
	<span class="email">{accountEmail}</span>
	<span class="sep">·</span>
	<button type="button" class="disconnect-link" onclick={() => (modalOpen = true)}>
		Disconnect
	</button>
</span>

{#if modalOpen}
	<DisconnectModal onClose={() => (modalOpen = false)} />
{/if}

<style>
	.account {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.9rem;
		color: #9a9a9e;
	}
	.email {
		color: #d0d0d4;
		max-width: 280px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sep {
		opacity: 0.5;
	}
	.disconnect-link {
		background: none;
		border: none;
		color: #8ab4ff;
		padding: 0;
		text-decoration: underline;
	}
</style>
