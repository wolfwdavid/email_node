<script lang="ts">
	import { onMount } from 'svelte';

	interface Props {
		onClose: () => void;
	}
	let { onClose }: Props = $props();

	// Global Escape-key handler — bind on mount, unbind on destroy. Keeps the
	// keyboard listener off non-interactive elements (a11y) while preserving the
	// expected dismiss behavior.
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
	<div
		class="modal"
		role="dialog"
		aria-modal="true"
		aria-labelledby="disconnect-title"
		tabindex="-1"
		onclick={(e) => e.stopPropagation()}
	>
		<h2 id="disconnect-title">Disconnect Gmail?</h2>
		<p>This will:</p>
		<ul>
			<li>Revoke the OAuth grant at Google</li>
			<li>Clear the local inbox cache</li>
			<li>Return to the Connect screen</li>
		</ul>
		<form method="POST" action="/api/auth/disconnect" class="actions">
			<button type="button" class="secondary" onclick={onClose}>Cancel</button>
			<button type="submit" class="primary">Disconnect</button>
		</form>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.6);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 10;
	}
	.modal {
		background: #1a1a1d;
		border: 1px solid #2a2a2e;
		border-radius: 8px;
		padding: 1.5rem;
		max-width: 420px;
		width: calc(100% - 2rem);
	}
	h2 {
		margin: 0 0 0.75rem 0;
		font-size: 1.05rem;
	}
	p {
		margin: 0 0 0.5rem 0;
		color: #d0d0d4;
	}
	ul {
		margin: 0 0 1.25rem 0;
		padding-left: 1.25rem;
		color: #d0d0d4;
	}
	li {
		margin-bottom: 0.3rem;
	}
	.actions {
		display: flex;
		gap: 0.75rem;
		justify-content: flex-end;
	}
	button {
		padding: 0.5rem 1rem;
		border-radius: 6px;
		border: 1px solid #2a2a2e;
		background: #2a2a2e;
		color: #e8e8e8;
		font-weight: 500;
	}
	.primary {
		background: #cc5252;
		border-color: #cc5252;
		color: #fff;
	}
</style>
