<script lang="ts">
	interface Row {
		threadId: string;
		from: string;
		subject: string;
		relativeDate: string;
	}
	interface Props {
		rows: Row[];
	}
	let { rows }: Props = $props();
</script>

{#if rows.length === 0}
	<p class="empty">No threads in your inbox.</p>
{:else}
	<ol class="threads">
		{#each rows as row (row.threadId)}
			<li>
				<a
					href={`https://mail.google.com/mail/u/0/#inbox/${row.threadId}`}
					target="_blank"
					rel="noopener noreferrer"
				>
					<div class="line-1">
						<span class="from">{row.from || '(no sender)'}</span>
						<span class="date">{row.relativeDate}</span>
					</div>
					<div class="line-2">{row.subject || '(no subject)'}</div>
				</a>
			</li>
		{/each}
	</ol>
{/if}

<style>
	.empty {
		color: #9a9a9e;
		padding: 2rem 0;
	}
	.threads {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	li {
		border-bottom: 1px solid #1f1f23;
	}
	li a {
		display: block;
		padding: 0.85rem 0;
		color: inherit;
		text-decoration: none;
	}
	li a:hover {
		background: #15151a;
	}
	.line-1 {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		font-size: 0.88rem;
		color: #9a9a9e;
		margin-bottom: 0.2rem;
	}
	.from {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.date {
		flex-shrink: 0;
	}
	.line-2 {
		color: #e8e8e8;
		font-size: 0.95rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
