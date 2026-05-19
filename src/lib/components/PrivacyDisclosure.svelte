<script lang="ts">
	interface Props {
		accepted: boolean;
		onToggle: (next: boolean) => void;
	}
	let { accepted, onToggle }: Props = $props();
</script>

<section class="disclosure">
	<h2>Before you connect Gmail:</h2>
	<ul>
		<li>
			We send the subject and the first 200 characters of each email to Anthropic to cluster your
			inbox into topics.
		</li>
		<li>
			Full email bodies stay on this device and are only sent to Anthropic when you click
			'Summarize' on a thread.
		</li>
		<li>Your full inbox cache lives in this browser's IndexedDB, not on our server.</li>
		<li>Disconnecting Gmail wipes the cache and revokes the OAuth grant.</li>
	</ul>
	<label class="accept-row">
		<input
			type="checkbox"
			name="privacy_accepted"
			value="1"
			checked={accepted}
			onchange={(e) => onToggle((e.currentTarget as HTMLInputElement).checked)}
		/>
		<span>I understand and accept.</span>
	</label>
</section>

<style>
	.disclosure {
		margin-bottom: 2rem;
	}
	h2 {
		font-size: 1rem;
		font-weight: 600;
		margin: 0 0 0.75rem 0;
	}
	ul {
		padding-left: 1.25rem;
		margin: 0 0 1.25rem 0;
	}
	li {
		margin-bottom: 0.5rem;
		line-height: 1.45;
		color: #d0d0d4;
	}
	.accept-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.accept-row input {
		width: 1.1rem;
		height: 1.1rem;
		cursor: pointer;
	}
</style>
