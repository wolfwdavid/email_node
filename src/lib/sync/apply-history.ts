import { db } from '$lib/db/schema';

/**
 * Gmail history.list response shapes — narrow to the Phase 2 fields we use.
 * See 02-RESEARCH.md §"Plan 02-04" subsection B for the per-history-type
 * Phase 2 action table.
 */
export interface HistoryMessageRef {
	id: string;
	threadId: string;
	labelIds?: string[];
}

export interface HistoryEntry {
	id?: string;
	messagesAdded?: Array<{ message: HistoryMessageRef }>;
	labelsAdded?: Array<{ message: HistoryMessageRef; labelIds: string[] }>;
	labelsRemoved?: Array<{ message: HistoryMessageRef; labelIds: string[] }>;
	// messagesDeleted is acknowledged here but intentionally ignored in Phase 2 —
	// Phase 5 (triage delete) is the right owner.
	messagesDeleted?: Array<{ message: HistoryMessageRef }>;
}

export interface HistoryListResponse {
	history?: HistoryEntry[];
	historyId?: string;
	nextPageToken?: string;
}

export interface ApplyHistoryResult {
	needsBatchFetch: Array<{ id: string; threadId: string }>;
	finalHistoryId: string | null;
}

/**
 * Apply a history.list response to Dexie.
 *
 * - `messagesAdded` entries surface as `needsBatchFetch` for the caller to
 *   fetch full metadata via /api/gmail/batch-get. The row is NOT written
 *   from this function — history.list doesn't include enough metadata.
 * - `labelsAdded` / `labelsRemoved` apply directly to existing rows inside
 *   a single atomic db.transaction('rw', db.messages, ...) so observers
 *   never see a partial state.
 * - Label changes targeting threads NOT in Dexie are silently skipped — no
 *   partial row is inserted. The thread will land via messages.list if it
 *   matches the sync window.
 * - `messagesDeleted` entries are intentionally ignored (Phase 5 scope).
 *
 * Multiple label-change entries for the same thread within one response are
 * coalesced before writing: a later "add X" cancels an earlier "remove X"
 * for the same label id (and vice versa). This keeps the final write
 * idempotent regardless of ordering inside the response.
 */
export async function applyHistoryDeltas(resp: HistoryListResponse): Promise<ApplyHistoryResult> {
	const needsBatchFetch: Array<{ id: string; threadId: string }> = [];

	const labelUpdates = new Map<string, { addedLabels: Set<string>; removedLabels: Set<string> }>();

	for (const entry of resp.history ?? []) {
		// 1. Track messagesAdded refs for the caller to batch-fetch.
		for (const add of entry.messagesAdded ?? []) {
			needsBatchFetch.push({ id: add.message.id, threadId: add.message.threadId });
		}

		// 2. Coalesce label changes by threadId.
		for (const la of entry.labelsAdded ?? []) {
			const key = la.message.threadId;
			const ex = labelUpdates.get(key) ?? { addedLabels: new Set(), removedLabels: new Set() };
			for (const lid of la.labelIds) {
				ex.addedLabels.add(lid);
				ex.removedLabels.delete(lid); // a later add cancels an earlier remove
			}
			labelUpdates.set(key, ex);
		}
		for (const lr of entry.labelsRemoved ?? []) {
			const key = lr.message.threadId;
			const ex = labelUpdates.get(key) ?? { addedLabels: new Set(), removedLabels: new Set() };
			for (const lid of lr.labelIds) {
				ex.removedLabels.add(lid);
				ex.addedLabels.delete(lid);
			}
			labelUpdates.set(key, ex);
		}

		// 3. messagesDeleted — intentionally ignored in Phase 2 (Phase 5 scope).
	}

	// 4. Apply label updates atomically.
	if (labelUpdates.size > 0) {
		await db.transaction('rw', db.messages, async () => {
			for (const [threadId, change] of labelUpdates) {
				const existing = await db.messages.get(threadId);
				if (!existing) continue; // no-op for unknown threads
				const newLabels = new Set(existing.labelIds);
				for (const l of change.addedLabels) newLabels.add(l);
				for (const l of change.removedLabels) newLabels.delete(l);
				const labelIds = Array.from(newLabels);
				await db.messages.update(threadId, {
					labelIds,
					isRead: !labelIds.includes('UNREAD'),
					isStarred: labelIds.includes('STARRED')
				});
			}
		});
	}

	return {
		needsBatchFetch,
		finalHistoryId: resp.historyId ?? null
	};
}
