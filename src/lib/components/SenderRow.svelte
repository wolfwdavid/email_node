<script lang="ts">
	import { relativeDate } from '$lib/utils/relativeDate';
	import type { SenderGroup } from '$lib/db/stores';

	interface Props {
		group: SenderGroup;
		onClick: (domain: string) => void;
	}
	let { group, onClick }: Props = $props();
</script>

<button
	type="button"
	class="row"
	data-testid="sender-row"
	data-domain={group.domain}
	onclick={() => onClick(group.domain)}
>
	<div class="line-1">
		<span class="domain">{group.domain} · {group.threadCount} threads</span>
		<span class="date">{relativeDate(new Date(group.latestActivity))}</span>
	</div>
	<div class="line-2">{group.latestSubject || '(no subject)'}</div>
</button>

<style>
	.row {
		display: block;
		width: 100%;
		text-align: left;
		background: none;
		border: none;
		border-bottom: 1px solid #1f1f23;
		color: inherit;
		padding: 0.85rem 0;
		cursor: pointer;
	}
	.row:hover {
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
	.domain {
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
