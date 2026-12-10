import { GROUP_TABLES, type MirrorDb } from './database.js';
import type { ExpenseRow, GroupSnapshot, MetaRow, OverviewSnapshot, PrefsRow } from './types.js';

const ALL_TABLES = ['groups', 'categories', 'meta', ...GROUP_TABLES] as const;

async function removeGroupRows(db: MirrorDb, groupId: string): Promise<void> {
	await Promise.all(GROUP_TABLES.map((table) => db[table].where('group').equals(groupId).delete()));
}

/** Removes a group and everything stored for it. */
export function removeGroup(db: MirrorDb, groupId: string): Promise<void> {
	return db.transaction('rw', [db.groups, ...GROUP_TABLES.map((t) => db[t])], async () => {
		await removeGroupRows(db, groupId);
		await db.groups.delete(groupId);
	});
}

/**
 * Replaces the overview in one transaction: groups the user no longer belongs to disappear with
 * all their data, so readers never see a half-applied refresh.
 */
export function replaceOverview(db: MirrorDb, snapshot: OverviewSnapshot): Promise<void> {
	return db.transaction(
		'rw',
		ALL_TABLES.map((t) => db[t]),
		async () => {
			const keep = new Set(snapshot.groups.map((g) => g.id));
			const stored = await db.groups.toCollection().primaryKeys();
			for (const id of stored) if (!keep.has(id)) await removeGroupRows(db, id);

			await Promise.all([db.groups.clear(), db.categories.clear()]);
			await db.prefs.clear();
			await db.participants.clear();
			await Promise.all([
				db.groups.bulkPut(snapshot.groups),
				db.categories.bulkPut(snapshot.categories),
				db.prefs.bulkPut(snapshot.prefs),
				db.participants.bulkPut(snapshot.participants)
			]);
		}
	);
}

/** Replaces one group's rows in a single transaction. */
export function replaceGroup(db: MirrorDb, snapshot: GroupSnapshot): Promise<void> {
	return db.transaction('rw', [db.groups, ...GROUP_TABLES.map((t) => db[t])], async () => {
		const groupId = snapshot.group.id;
		await Promise.all(
			(['participants', 'expenses', 'recurring_series', 'activities', 'documents'] as const).map(
				(table) => db[table].where('group').equals(groupId).delete()
			)
		);
		await Promise.all([
			db.groups.put(snapshot.group),
			db.participants.bulkPut(snapshot.participants),
			db.expenses.bulkPut(snapshot.expenses),
			db.recurring_series.bulkPut(snapshot.series),
			db.activities.bulkPut(snapshot.activities),
			db.documents.bulkPut(snapshot.documents)
		]);
	});
}

export function putExpense(db: MirrorDb, row: ExpenseRow): Promise<void> {
	return db.expenses.put(row).then(() => undefined);
}

export function deleteExpenseRow(db: MirrorDb, expenseId: string): Promise<void> {
	return db.transaction('rw', [db.expenses, db.documents], async () => {
		await db.expenses.delete(expenseId);
		await db.documents.where('expense').equals(expenseId).delete();
	});
}

export function putPrefs(db: MirrorDb, row: PrefsRow): Promise<void> {
	return db.prefs.put(row).then(() => undefined);
}

export function setMeta(db: MirrorDb, key: MetaRow['key'], value: MetaRow['value']) {
	return db.meta.put({ key, value }).then(() => undefined);
}
