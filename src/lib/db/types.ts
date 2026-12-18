import type { ActivityType, RecurrenceRule, SplitMode } from '../types.js';
import type { SplittingOptions } from '../schemas.js';
import type { ExpenseChange } from '../groups/expense-changes.js';

/** Rows keep PocketBase's field names so a record maps 1:1; `expand` and collection ids are dropped. */

export type GroupRow = {
	id: string;
	name: string;
	information: string;
	currency: string;
	currency_code: string;
	owner: string;
	members: string[];
	invite_key: string;
	delete_at: string;
	/** Empty unless the owner archived the group. */
	archived_at: string;
	/** Category ids the group leaves out of its expense form; absent on rows saved before it existed. */
	hidden_categories?: string[];
	/** Suggested payments follow each pair's debts (bananasplit#170); absent on older rows, read as off. */
	pairwise_debts?: boolean;
	rev: number;
	created: string;
	updated: string;
};

export type ParticipantRow = {
	id: string;
	group: string;
	name: string;
	user: string;
	/** Left out of new expenses; absent on rows mirrored before it existed, read as active. */
	inactive?: boolean;
	rev: number;
	created: string;
	updated: string;
};

export type CategoryRow = {
	id: string;
	key: string;
	grouping: string;
	name: string;
	sort_order: number;
	spliit_id: number;
};

export type PaidForRow = {
	participant: string;
	/** The stored input weight, see docs/splits.md. */
	shares: number;
	/** The stored owed amount in minor units. */
	amount: number;
};

export type ExpenseRow = {
	id: string;
	group: string;
	expense_date: string;
	title: string;
	/**
	 * Per group, from 1 (bananasplit#192). The server assigns it, so 0 or absent until a new
	 * expense has synced.
	 */
	number?: number;
	category: string;
	amount: number;
	original_amount: number;
	original_currency: string;
	conversion_rate: number;
	paid_by: string;
	is_reimbursement: boolean;
	split_mode: SplitMode;
	notes: string;
	recurrence_rule: RecurrenceRule;
	series: string;
	created_by: string;
	rev: number;
	external_source: string;
	external_id: string;
	/**
	 * When the expense was deleted (bananasplit#177); empty or absent for a live one. A deleted
	 * expense stays until `purge_at`, out of balances and stats.
	 */
	deleted_at?: string;
	/** When the server removes the deleted expense for good; empty until the deletion has synced. */
	purge_at?: string;
	created: string;
	updated: string;
	paid_for: PaidForRow[];
};

export type SeriesRow = {
	id: string;
	group: string;
	rule: Exclude<RecurrenceRule, 'NONE'>;
	anchor_day: number;
	next_date: string;
	status: 'active' | 'paused' | 'ended';
	last_expense: string;
	occurrences: number;
	created_by: string;
	ended_at: string;
	/** The last day an occurrence may fall on, '' for none (bananasplit#164). Absent in older mirrors. */
	end_date: string;
	rev: number;
	created: string;
	updated: string;
};

export type ActivityRow = {
	id: string;
	group: string;
	user: string;
	time: string;
	activity_type: ActivityType;
	participant: string;
	/** The actor's name when the row was written; still there after the participant is deleted. */
	actor_name: string;
	expense: string;
	/** The expense's number when the row was written (bananasplit#176); 0 or absent if unknown. */
	expense_number?: number;
	series: string;
	data: string;
	/** What an expense edit changed (bananasplit#174); absent on other entries and older edits. */
	changes?: ExpenseChange[] | null;
};

export type PrefsRow = {
	id: string;
	user: string;
	group: string;
	favorite: boolean;
	/**
	 * Notifications about this group by category (bananasplit#159): each field holds the change
	 * from the default, read through `#lib/groups/push-prefs.ts`.
	 */
	push_expenses_mine_off: boolean;
	push_expenses_others_off: boolean;
	push_reimbursements_mine_off: boolean;
	push_reimbursements_others_on: boolean;
	push_members_off: boolean;
	/** The fields above apply; otherwise the group follows the account's defaults. */
	push_custom: boolean;
	/** Do not fill the category in from the title (bananasplit#155). */
	category_suggestions_off: boolean;
	/** Leave the "Frequently used" group out of the category picker (bananasplit#155). */
	frequent_categories_off: boolean;
	default_splitting: SplittingOptions | null;
	created: string;
	updated: string;
};

/** Metadata only; blobs belong to the offline documents ticket (bananasplit#60). */
export type DocumentRow = {
	id: string;
	group: string;
	expense: string;
	file: string;
	width: number;
	height: number;
	created: string;
	updated: string;
};

/** What the server's groups summary knows that the mirror's rows do not (bananasplit#20). */
export type SummaryRow = {
	group: string;
	/** `YYYY-MM-DD` of the group's latest expense on the server, `''` when it has none. */
	last_expense_date: string;
	/**
	 * What the user is owed (negative: owes) in the group, in minor units, as the server summed it.
	 * Absent when the server did not say, for example in a mirror from before bananasplit#38.
	 */
	balance?: number;
};

/** A favourite toggled on this device that the server has not confirmed yet; the latest intent wins. */
export type PendingFavoriteRow = { group: string; favorite: boolean };

export type MetaRow = { key: string; value: string | number | boolean };

/** Everything not scoped to one group: the user's groups, their people, preferences, categories. */
export type OverviewSnapshot = {
	groups: GroupRow[];
	participants: ParticipantRow[];
	prefs: PrefsRow[];
	categories: CategoryRow[];
	summaries: SummaryRow[];
};

export type GroupSnapshot = {
	group: GroupRow;
	participants: ParticipantRow[];
	expenses: ExpenseRow[];
	series: SeriesRow[];
	activities: ActivityRow[];
	documents: DocumentRow[];
};

/**
 * A receipt photo picked while the server could not be reached (bananasplit#60). `id` is the record
 * id the document will have on the server, so the queued expense lists it like any other and
 * nothing in the payload is rewritten when it uploads. `uploaded` is set once the server has it,
 * so a retry of the expense does not send the picture again.
 */
export type PendingDocumentRow = {
	id: string;
	group: string;
	name: string;
	type: string;
	size: number;
	width: number;
	height: number;
	blob: Blob;
	created: number;
	uploaded: boolean;
};

/**
 * A picture of a document the server has, kept so it can be shown offline (bananasplit#84).
 * `variant` is `original` or a thumbnail size, `key` is `id|variant`, and `lastUsed` orders eviction.
 */
export type DocumentFileRow = {
	key: string;
	id: string;
	group: string;
	variant: string;
	blob: Blob;
	size: number;
	lastUsed: number;
};

/** The rate of 1 `base` in `quote` on `date`, as the server's rate route answers. */
export type RateEntry = { date: string; base: string; quote: string; rate: number };

/** A looked-up exchange rate (bananasplit#60), under `date|base|quote`. `entries` is empty when the server had none. */
export type RateCacheRow = {
	key: string;
	entries: RateEntry[];
	fetchedAt: number;
};
