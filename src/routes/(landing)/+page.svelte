<script lang="ts">
	import PrivacyDisclosure from '$lib/components/PrivacyDisclosure.svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';

	let accepted = $state(false);

	// Surface oauth_error or need_privacy redirects if present.
	const error = $derived(page.url.searchParams.get('oauth_error'));
	const needPrivacy = $derived(page.url.searchParams.get('need_privacy') === '1');
</script>

{#if error}
	<div class="error-banner" role="alert">
		Google returned an OAuth error: <code>{error}</code>.
		<a href={resolve('/')}>Try again</a>
	</div>
{/if}

{#if needPrivacy}
	<div class="info-banner" role="status">
		Please accept the privacy disclosure before connecting Gmail.
	</div>
{/if}

<form method="POST" action="?/accept">
	<PrivacyDisclosure {accepted} onToggle={(next) => (accepted = next)} />
	<button type="submit" disabled={!accepted}>Connect Gmail</button>
</form>

<style>
	.error-banner,
	.info-banner {
		padding: 0.75rem 1rem;
		border-radius: 6px;
		margin-bottom: 1.5rem;
		font-size: 0.9rem;
	}
	.error-banner {
		background: #3a1a1a;
		color: #ffb4b4;
		border: 1px solid #5a2a2a;
	}
	.info-banner {
		background: #1a2a3a;
		color: #b4d4ff;
		border: 1px solid #2a4a5a;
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
	code {
		background: #2a1a1a;
		padding: 0.1rem 0.3rem;
		border-radius: 3px;
		font-family: ui-monospace, monospace;
	}
</style>
