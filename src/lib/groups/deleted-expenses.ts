import type { ExpenseRow } from '../db/types.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** PocketBase's timestamp format, so rows marked on the device sort like stored ones. */
export const dbStamp = (ms: number) => new Date(ms).toISOString().replace('T', ' ');

const toMs = (stamp: string) => Date.parse(stamp.replace(' ', 'T'));

/**
 * Whether the expense is soft-deleted (bananasplit#177): out of balances, stats, search and
 * export, shown only in the list's Deleted section and on its own page until it is purged.
 * Rows mirrored before the field existed have none and are live.
 */
export const isDeletedExpense = (row: Pick<ExpenseRow, 'deleted_at'>) => Boolean(row.deleted_at);

/** The group's expenses split into live ones and deleted ones, each keeping its order. */
export function partitionExpenses(rows: readonly ExpenseRow[]): {
	live: ExpenseRow[];
	deleted: ExpenseRow[];
} {
	const live: ExpenseRow[] = [];
	const deleted: ExpenseRow[] = [];
	for (const row of rows) (isDeletedExpense(row) ? deleted : live).push(row);
	return { live, deleted };
}

/** Most recently deleted first; ties by id, so the order never flickers. */
export function compareDeleted(a: ExpenseRow, b: ExpenseRow): number {
	const x = a.deleted_at ?? '';
	const y = b.deleted_at ?? '';
	if (x !== y) return x < y ? 1 : -1;
	return a.id < b.id ? 1 : -1;
}

/**
 * When the expense is removed for good, as milliseconds: the server's date, or for a deletion
 * still waiting on the device the date it will get with `graceDays` of grace.
 */
export function purgeTime(row: Pick<ExpenseRow, 'deleted_at' | 'purge_at'>, graceDays: number) {
	if (row.purge_at) return toMs(row.purge_at);
	return row.deleted_at ? toMs(row.deleted_at) + graceDays * DAY_MS : NaN;
}

/** The purge day, `YYYY-MM-DD` in UTC, as the group deletion banner shows its date. */
export function purgeDay(row: Pick<ExpenseRow, 'deleted_at' | 'purge_at'>, graceDays: number) {
	const ms = purgeTime(row, graceDays);
	return Number.isNaN(ms) ? '' : new Date(ms).toISOString().slice(0, 10);
}

/** Whether the deleted expense can still be restored at `now`. */
export function canRestoreExpense(
	row: Pick<ExpenseRow, 'deleted_at' | 'purge_at'>,
	graceDays: number,
	now = Date.now()
) {
	return isDeletedExpense(row) && purgeTime(row, graceDays) > now;
}

/** The purge day of an expense deleted `now`, `YYYY-MM-DD` in UTC, for the confirmation. */
export const plannedPurgeDay = (graceDays: number, now = Date.now()) =>
	new Date(now + graceDays * DAY_MS).toISOString().slice(0, 10);
