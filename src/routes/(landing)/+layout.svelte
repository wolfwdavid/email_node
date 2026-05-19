<script lang="ts">
	let { children } = $props();
</script>

<div class="landing-shell">
	<header class="brand">
		<h1>Email Node</h1>
		<p class="tagline">Your inbox, as a universe.</p>
	</header>
	<main>
		{@render children?.()}
	</main>
</div>

<style>
	.landing-shell {
		max-width: 560px;
		margin: 0 auto;
		padding: 4rem 1.5rem;
	}
	.brand h1 {
		margin: 0 0 0.25rem 0;
		font-size: 1.75rem;
		letter-spacing: -0.01em;
	}
	.tagline {
		margin: 0 0 2.5rem 0;
		color: #9a9a9e;
		font-size: 1rem;
	}
</style>
