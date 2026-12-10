import type { MirrorDb } from '../db/database.js';
import {
	applyGroupChanges,
	getGroupCursor,
	removeGroup,
	replaceActivities,
	replaceGroupRows,
	type GroupChangeSet
} from '../db/write.js';
import type { GroupChanges, RemoteSource } from './remote.js';

const emptyChanges = (): GroupChangeSet => ({
	group: null,
	participants: [],
	expenses: [],
	series: [],
	documents: [],
	deleted: []
});

/** Keeps the last row per id: a row the feed delivers twice (its re-read boundary) is one row. */
function byId<T extends { id: string }>(rows: T[]): T[] {
	return [...new Map(rows.map((row) => [row.id, row])).values()];
}

function merge(into: GroupChangeSet, page: GroupChanges): GroupChangeSet {
	return {
		group: page.group ?? into.group,
		participants: byId([...into.participants, ...page.participants]),
		expenses: byId([...into.expenses, ...page.expenses]),
		series: byId([...into.series, ...page.series]),
		documents: byId([...into.documents, ...page.documents]),
		deleted: [...into.deleted, ...page.deleted]
	};
}

/**
 * Brings one group's mirror up to date from the change feed. Pages are collected first and applied
 * in one transaction, so readers never see an expense before the participant it refers to.
 *
 * With a stored cursor only what changed is pulled and merged. Without one (first visit, or the
 * server asked for a resync because the cursor outlived its tombstones) the pages form a full
 * snapshot and the mirror is made equal to it. A group the server no longer shows is removed.
 */
export async function syncGroup(
	db: MirrorDb,
	remote: RemoteSource,
	groupId: string
): Promise<void> {
	let cursor = await getGroupCursor(db, groupId);
	let snapshot = cursor === '';
	let changes = emptyChanges();

	for (;;) {
		const page = await remote.pullChanges(groupId, cursor);
		if (page === null) {
			await removeGroup(db, groupId);
			return;
		}
		if (page.resyncRequired) {
			cursor = '';
			snapshot = true;
			changes = emptyChanges();
			continue;
		}
		changes = merge(changes, page);
		cursor = page.cursor;
		if (!page.hasMore) break;
	}

	if (snapshot) await replaceGroupRows(db, groupId, changes, cursor);
	else await applyGroupChanges(db, groupId, changes, cursor);

	await replaceActivities(db, groupId, await remote.loadActivities(groupId));
}
