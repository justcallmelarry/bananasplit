import { GROUP_TABLES, type MirrorDb } from './database.js';
import type {
	ActivityRow,
	DocumentRow,
	ExpenseRow,
	GroupRow,
	MetaRow,
	OverviewSnapshot,
	ParticipantRow,
	PrefsRow,
	SeriesRow
} from './types.js';

const ALL_TABLES = [
	'groups',
	'categories',
	'meta',
	'summaries',
	'pending_prefs',
	...GROUP_TABLES
] as const;

/** Where the mirror keeps how far it has read a group's change feed. */
export const groupCursorKey = (groupId: string) => `cursor:${groupId}`;

async function removeGroupRows(db: MirrorDb, groupId: string): Promise<void> {
	await Promise.all(GROUP_TABLES.map((table) => db[table].where('group').equals(groupId).delete()));
	await db.meta.delete(groupCursorKey(groupId));
	await db.summaries.delete(groupId);
	await db.pending_prefs.delete(groupId);
}

/** Removes a group and everything stored for it. */
export function removeGroup(db: MirrorDb, groupId: string): Promise<void> {
	return db.transaction(
		'rw',
		ALL_TABLES.map((t) => db[t]),
		async () => {
			await removeGroupRows(db, groupId);
			await db.groups.delete(groupId);
		}
	);
}

export async function getGroupCursor(db: MirrorDb, groupId: string): Promise<string> {
	const row = await db.meta.get(groupCursorKey(groupId));
	return typeof row?.value === 'string' ? row.value : '';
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

			await Promise.all([db.groups.clear(), db.categories.clear(), db.summaries.clear()]);
			await db.prefs.clear();
			await db.participants.clear();
			await Promise.all([
				db.groups.bulkPut(snapshot.groups),
				db.categories.bulkPut(snapshot.categories),
				db.prefs.bulkPut(snapshot.prefs),
				db.participants.bulkPut(snapshot.participants),
				db.summaries.bulkPut(snapshot.summaries)
			]);
		}
	);
}

/** What the feed delivered for a group, merged over all its pages. */
export type GroupChangeSet = {
	group: GroupRow | null;
	participants: ParticipantRow[];
	expenses: ExpenseRow[];
	series: SeriesRow[];
	documents: DocumentRow[];
	deleted: { collection: string; id: string }[];
};

const SYNCED_GROUP_TABLES = ['participants', 'expenses', 'recurring_series', 'documents'] as const;

/**
 * Makes the mirror equal to a full snapshot of the group: whatever the server no longer has
 * disappears. Used for the first pull and after the server asked for a resync.
 */
export function replaceGroupRows(
	db: MirrorDb,
	groupId: string,
	changes: GroupChangeSet,
	cursor: string
): Promise<void> {
	return db.transaction('rw', [db.groups, db.meta, ...GROUP_TABLES.map((t) => db[t])], async () => {
		await Promise.all(
			SYNCED_GROUP_TABLES.map((table) => db[table].where('group').equals(groupId).delete())
		);
		await Promise.all([
			changes.group ? db.groups.put(changes.group) : undefined,
			db.participants.bulkPut(changes.participants),
			db.expenses.bulkPut(changes.expenses),
			db.recurring_series.bulkPut(changes.series),
			db.documents.bulkPut(changes.documents),
			db.meta.put({ key: groupCursorKey(groupId), value: cursor })
		]);
	});
}

type Versioned = { id: string; updated: string; rev: number };

/** The rows that differ from what the mirror has. The feed re-reads its boundary, so many do not. */
function changedRows<T extends Versioned>(rows: T[], existing: (T | undefined)[]): T[] {
	return rows.filter(
		(row, i) => existing[i]?.updated !== row.updated || existing[i]?.rev !== row.rev
	);
}

/**
 * Merges what changed since the cursor into the mirror in one transaction, then moves the cursor.
 * Rows are matched by id and only written when they differ, so redelivered rows cost nothing and
 * wake nobody.
 */
export function applyGroupChanges(
	db: MirrorDb,
	groupId: string,
	changes: GroupChangeSet,
	cursor: string
): Promise<void> {
	return db.transaction('rw', [db.groups, db.meta, ...GROUP_TABLES.map((t) => db[t])], async () => {
		if (changes.group) {
			const stored = await db.groups.get(changes.group.id);
			if (stored?.updated !== changes.group.updated) await db.groups.put(changes.group);
		}

		const participants = changedRows(
			changes.participants,
			await db.participants.bulkGet(changes.participants.map((r) => r.id))
		);
		const series = changedRows(
			changes.series,
			await db.recurring_series.bulkGet(changes.series.map((r) => r.id))
		);
		const expenses = changedRows(
			changes.expenses,
			await db.expenses.bulkGet(changes.expenses.map((r) => r.id))
		);
		await Promise.all([db.participants.bulkPut(participants), db.recurring_series.bulkPut(series)]);

		// An expense's documents are replaced as a set along with it.
		for (const expense of expenses) await db.documents.where('expense').equals(expense.id).delete();
		const changed = new Set(expenses.map((e) => e.id));
		await Promise.all([
			db.expenses.bulkPut(expenses),
			db.documents.bulkPut(changes.documents.filter((d) => changed.has(d.expense)))
		]);

		for (const { collection, id } of changes.deleted) {
			if (collection === 'expenses') {
				await db.expenses.delete(id);
				await db.documents.where('expense').equals(id).delete();
			} else if (collection === 'participants') {
				await db.participants.delete(id);
			} else if (collection === 'recurring_series') {
				await db.recurring_series.delete(id);
			}
		}

		const key = groupCursorKey(groupId);
		if ((await db.meta.get(key))?.value !== cursor) await db.meta.put({ key, value: cursor });
	});
}

/** Replaces a group's activity entries (the newest few, fetched apart from the feed). */
export function replaceActivities(
	db: MirrorDb,
	groupId: string,
	activities: ActivityRow[]
): Promise<void> {
	return db.transaction('rw', db.activities, async () => {
		await db.activities.where('group').equals(groupId).delete();
		await db.activities.bulkPut(activities);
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
