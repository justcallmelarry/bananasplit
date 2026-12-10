import type { SplittingOptions, ExpenseFormValues } from '../schemas.js';
import type { ExpenseRow, GroupSnapshot, OverviewSnapshot, PrefsRow } from '../db/types.js';

export type PrefsInput = {
	/** The existing row, when there is one. */
	id?: string;
	group: string;
	favorite?: boolean;
	default_splitting?: SplittingOptions | null;
};

/**
 * Where the mirror's data comes from and where writes go. The first implementation refetches
 * whole snapshots and calls the expense routes directly (online only); the change feed
 * (bananasplit#55) and the outbox (bananasplit#58) replace it without touching the repositories.
 */
export interface RemoteSource {
	loadOverview(): Promise<OverviewSnapshot>;
	/** `null` when the group no longer exists or the user is no longer a member. */
	loadGroup(groupId: string): Promise<GroupSnapshot | null>;
	/** `id` is the record id the client minted, so its preview of the split is the stored one. */
	createExpense(groupId: string, values: ExpenseFormValues, id: string): Promise<ExpenseRow>;
	updateExpense(groupId: string, expenseId: string, values: ExpenseFormValues): Promise<ExpenseRow>;
	deleteExpense(groupId: string, expenseId: string): Promise<void>;
	savePrefs(input: PrefsInput): Promise<PrefsRow>;
}
