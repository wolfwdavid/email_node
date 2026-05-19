<script lang="ts">
	import '$lib/styles/global.css';
	let { children } = $props();
</script>

{@render children?.()}

<style>
	:global(html, body) {
		margin: 0;
		padding: 0;
		font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
		background: #0e0e10;
		color: #e8e8e8;
		min-height: 100vh;
	}
	:global(a) {
		color: #8ab4ff;
	}
	:global(*) {
		box-sizing: border-box;
	}
</style>
