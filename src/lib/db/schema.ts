import Dexie, { type EntityTable } from 'dexie';

// ── Thread-level message metadata ──────────────────────────────────────────
export interface MessageRow {
	threadId: string; // PK — Gmail threadId (thread-as-unit, per G-05)
	messageId: string; // Gmail messageId of the representative (most recent) message
	senderDomain: string; // "stripe.com" — extracted from From header
	senderDisplayName: string; // "Stripe Receipts" or raw address if no name
	subject: string;
	snippet: string; // first ~200 chars, Gmail-cleaned
	internalDate: number; // ms epoch — used for all date sorting
	labelIds: string[]; // ['INBOX', 'UNREAD', 'STARRED', ...]
	// Derived flags (materialized from labelIds for fast filtering)
	isRead: boolean; // !labelIds.includes('UNREAD')
	isStarred: boolean; // labelIds.includes('STARRED')
}

// ── Sync state checkpoint ──────────────────────────────────────────────────
export interface SyncStateRow {
	id: 1; // singleton: always id=1
	phase: 'idle' | 'fetching_recent' | 'fetching_history' | 'live';
	historyId: string | null; // baseline historyId from /api/sync/start
	// fetching_recent checkpoint
	recentPageToken: string | null; // Gmail pageToken for next list page; null = done
	recentDone: number; // count of threads written so far
	recentTotal: number | null; // resultSizeEstimate from first list response
	// fetching_history checkpoint (Phase 6 scope — reserved, null in Phase 2)
	historyPageToken: string | null;
	historyDone: number;
	historyTotal: number | null;
	// freshness
	lastSuccessfulPollAt: number | null; // ms epoch — drives "N ago" chip text
	lastAttemptedAt: number | null;
}

// ── Rolling error log (META-04) ────────────────────────────────────────────
export interface ErrorRow {
	id: string; // `${Date.now()}-${rand6}`
	ts: number; // ms epoch
	severity: 'warn' | 'error';
	kind: 'gmail_http' | 'backoff' | 'history_fallback' | 'dexie' | 'sync_internal';
	message: string;
	context: {
		httpStatus?: number;
		retryAfterMs?: number;
		delayMs?: number;
		endpoint?: string;
		batchSize?: number;
		historyId?: string;
	};
}

// ── Database class ─────────────────────────────────────────────────────────
export class EmailNodeDB extends Dexie {
	messages!: EntityTable<MessageRow, 'threadId'>;
	syncState!: EntityTable<SyncStateRow, 'id'>;
	errors!: EntityTable<ErrorRow, 'id'>;

	constructor() {
		super('email-node');

		// v1 — Phase 2 tables only.
		// Phase 3 adds: embeddings, clusters, companyNodes (version 2).
		// Phase 4 adds: logos (version 3).
		// Bump version each time. Never modify a past version block.
		this.version(1).stores({
			// Indexes: primary key + every field you filter/sort on.
			// [senderDomain+internalDate] — compound index for the drawer query
			//   (all threads for a domain ordered by date).
			// internalDate — for sorting the materialized sender-group projection.
			messages: 'threadId, senderDomain, internalDate, [senderDomain+internalDate]',
			syncState: 'id', // singleton — no additional indexes needed
			errors: 'id, ts' // ts index for pruning oldest entries
		});
	}
}

export const db = new EmailNodeDB();
