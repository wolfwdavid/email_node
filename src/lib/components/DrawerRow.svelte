<script lang="ts">
	import { relativeDate } from '$lib/utils/relativeDate';
	import type { MessageRow } from '$lib/db/schema';

	interface Props {
		row: MessageRow;
	}
	let { row }: Props = $props();
</script>

<!-- WARNING 9 — D-07 specifies a SINGLE "Open in Gmail" link, not a full-row anchor.
     The row itself is a <div>; the link is a distinct trailing <a> labeled "Open in Gmail". -->
<div class="row" class:read={row.isRead} data-testid="drawer-row" data-thread-id={row.threadId}>
	<div class="line-1">
		<span class="subject">{row.subject || '(no subject)'}</span>
		{#if row.isStarred}
			<span class="star" aria-label="starred">★</span>
		{/if}
	</div>
	<div class="line-2">
		<span class="sender">{row.senderDisplayName}</span>
		<span class="sep">·</span>
		<span class="date">{relativeDate(new Date(row.internalDate))}</span>
		<a
			class="gmail-link"
			data-testid="drawer-row-link"
			href={`https://mail.google.com/mail/u/0/#inbox/${row.threadId}`}
			target="_blank"
			rel="noopener noreferrer"
			aria-label={`Open thread "${row.subject || 'no subject'}" in Gmail`}>Open in Gmail ↗</a
		>
	</div>
</div>

<style>
	.row {
		display: block;
		padding: 0.7rem 0.5rem;
		border-bottom: 1px solid #2a2a2e;
		color: inherit;
	}
	.row:hover {
		background: #15151a;
	}
	.row.read .subject {
		color: #9a9a9e;
	}
	.line-1 {
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.92rem;
		color: #e8e8e8;
		margin-bottom: 0.15rem;
	}
	.subject {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.star {
		color: #ffd591;
		flex-shrink: 0;
	}
	.line-2 {
		font-size: 0.82rem;
		color: #9a9a9e;
		display: flex;
		align-items: center;
		gap: 0.3rem;
	}
	.sep {
		opacity: 0.5;
	}
	.gmail-link {
		margin-left: auto;
		color: #9ec5ff;
		text-decoration: none;
		font-size: 0.78rem;
	}
	.gmail-link:hover {
		text-decoration: underline;
	}
</style>
