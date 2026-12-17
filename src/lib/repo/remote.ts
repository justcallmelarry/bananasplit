import type { SplittingOptions, ExpenseFormValues } from '../schemas.js';
import type {
	ActivityRow,
	DocumentRow,
	ExpenseRow,
	GroupRow,
	OverviewSnapshot,
	ParticipantRow,
	PrefsRow,
	RateEntry,
	SeriesRow
} from '../db/types.js';
import type { UploadRefusal } from '../documents/upload-problem.js';

/**
 * A write the server refused with a 409. `stale`: the expense changed since the `baseRev` the
 * change was based on (`current` is its state now). `deleted`: the expense was deleted (an edit
 * of it, or a create whose expense was made and removed since); `current` is the soft-deleted
 * expense while it can still be restored. `taken`: the id exists with
 * different content.
 */
export class RemoteConflictError extends Error {
	constructor(
		readonly kind: 'stale' | 'deleted' | 'taken',
		readonly current: ExpenseRow | null,
		/** The documents `current` has on the server. */
		readonly currentDocuments: DocumentRow[] = []
	) {
		super(`Expense write conflict: ${kind}`);
		this.name = 'RemoteConflictError';
	}
}

/** How many of the newest activity entries each group keeps in the mirror, and per older page. */
export const ACTIVITY_LIMIT = 100;

/** Where the next older page starts: strictly before this entry in `(time, id)` order. */
export type ActivityCursor = { time: string; id: string };

/** The server refused a picture; the expense waiting for it cannot be sent until that is fixed. */
export class RemoteUploadError extends Error {
	constructor(readonly problem: UploadRefusal) {
		super(`Document upload refused: ${problem}`);
		this.name = 'RemoteUploadError';
	}
}

export type DocumentUpload = {
	/** The record id the picture gets, minted on the device. */
	id: string;
	group: string;
	file: Blob;
	name: string;
	width: number;
	height: number;
};

/** What a write answers with: the stored expense and the documents attached to it. */
export type ExpenseWrite = { expense: ExpenseRow; documents: DocumentRow[] };

/** What changed in a group: the rows to put and the ids to drop. */
export type GroupDelta = {
	group: GroupRow | null;
	participants: ParticipantRow[];
	expenses: ExpenseRow[];
	series: SeriesRow[];
	/** Metadata of the documents attached to the delivered expenses. */
	documents: DocumentRow[];
	deleted: { collection: string; id: string }[];
};

/** One page of the change feed (docs/api.md). */
export type GroupChanges = GroupDelta & {
	/** Opaque: send it back to continue from here. */
	cursor: string;
	hasMore: boolean;
	/** The cursor is older than the server remembers deletions: start over from an empty one. */
	resyncRequired: boolean;
};

export type PrefsInput = {
	/** The existing row, when there is one. */
	id?: string;
	group: string;
	favorite?: boolean;
	push_expenses_mine_off?: boolean;
	push_expenses_others_off?: boolean;
	push_reimbursements_mine_off?: boolean;
	push_reimbursements_others_on?: boolean;
	push_members_off?: boolean;
	push_custom?: boolean;
	category_suggestions_off?: boolean;
	frequent_categories_off?: boolean;
	default_splitting?: SplittingOptions | null;
};

/**
 * Where the mirror's data comes from and where writes go. Group data arrives through the change
 * feed (`pullChanges`); the outbox (bananasplit#58) will replace the direct write calls without
 * touching the repositories.
 */
export interface RemoteSource {
	loadOverview(): Promise<OverviewSnapshot>;
	/** One feed page after `cursor` ('' = from the start); `null` when the group is gone for this user. */
	pullChanges(groupId: string, cursor: string): Promise<GroupChanges | null>;
	/** The newest activity entries; not part of the feed. */
	loadActivities(groupId: string): Promise<ActivityRow[]>;
	/** Entries older than `cursor`, newest first, at most `limit`; fewer means there are no more. */
	loadActivitiesBefore(
		groupId: string,
		cursor: ActivityCursor,
		limit?: number
	): Promise<ActivityRow[]>;
	/** Every entry about one expense, newest first (its history, bananasplit#174). */
	loadExpenseActivities(groupId: string, expenseId: string): Promise<ActivityRow[]>;
	/** `id` is the record id the client minted, so its preview of the split is the stored one. */
	createExpense(groupId: string, values: ExpenseFormValues, id: string): Promise<ExpenseWrite>;
	/** With `baseRev` the server refuses (409) when the expense changed since that revision. */
	updateExpense(
		groupId: string,
		expenseId: string,
		values: ExpenseFormValues,
		baseRev?: number
	): Promise<ExpenseWrite>;
	/** Soft-deletes (bananasplit#177): the server keeps the expense, restorable, until its purge date. */
	deleteExpense(groupId: string, expenseId: string, baseRev?: number): Promise<void>;
	/** Takes back a soft-deleted expense; 409 once it is past its purge date. */
	restoreExpense(groupId: string, expenseId: string): Promise<ExpenseWrite>;
	savePrefs(input: PrefsInput): Promise<PrefsRow>;
	/** Stores a picture unattached under its own id; uploading one that is already there succeeds. */
	uploadDocument(upload: DocumentUpload): Promise<void>;
	/** The picture of a stored document, original or at a thumbnail size; rejects when it cannot be had. */
	loadDocumentFile(document: { id: string; file: string }, thumb?: string): Promise<Blob>;
	/** The server's rate for `date` (an empty list when it has none). */
	loadRate(input: { date: string; base: string; quote: string }): Promise<RateEntry[]>;
}
