import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteOtherMirrors, MirrorDb } from '../db/database.js';
import { getGroupCursor, groupCursorKey } from '../db/write.js';
import type { DocumentRow, ExpenseRow } from '../db/types.js';
import { syncGroup } from './group-sync.js';
import type { GroupChanges, RemoteSource } from './remote.js';
import { expenseRow, group, participant } from './test-support.js';

const dbs: MirrorDb[] = [];
const open = () => {
	const db = new MirrorDb('u1');
	dbs.push(db);
	return db;
};

afterEach(async () => {
	for (const db of dbs.splice(0)) db.close();
	await deleteOtherMirrors(null);
});

const page = (overrides: Partial<GroupChanges> = {}): GroupChanges => ({
	cursor: 'c1',
	hasMore: false,
	resyncRequired: false,
	group: null,
	participants: [],
	expenses: [],
	series: [],
	documents: [],
	deleted: [],
	...overrides
});

const stamped = (row: ExpenseRow, updated: string, rev = row.rev): ExpenseRow => ({
	...row,
	updated,
	rev
});

/** A remote that answers pulls from a script and records the cursors it was asked with. */
function scripted(...pages: (GroupChanges | null)[]) {
	const cursors: string[] = [];
	const remote = {
		async pullChanges(_groupId: string, cursor: string) {
			cursors.push(cursor);
			if (pages.length === 0) throw new Error('unexpected pull');
			return pages.shift()!;
		},
		async loadActivities() {
			return [];
		}
	} as unknown as RemoteSource;
	return { remote, cursors };
}

const e1 = expenseRow('e1', 'g1', 'alice', 1000, ['alice', 'bob']);
const e2 = expenseRow('e2', 'g1', 'bob', 500, ['alice']);
const doc = (id: string, expense: string): DocumentRow => ({
	id,
	group: 'g1',
	expense,
	file: `${id}.png`,
	width: 1,
	height: 1,
	created: '',
	updated: ''
});

const first = (...extra: Partial<GroupChanges>[]) =>
	page({
		cursor: 'c1',
		group: group('g1'),
		participants: [participant('alice', 'g1'), participant('bob', 'g1')],
		expenses: [e1, e2],
		...Object.assign({}, ...extra)
	});

describe('syncGroup', () => {
	it('stores a first snapshot and the cursor, and asks for the next page from it', async () => {
		const db = open();
		const { remote, cursors } = scripted(first(), page({ cursor: 'c2' }));

		await syncGroup(db, remote, 'g1');
		expect((await db.expenses.toArray()).map((e) => e.id).sort()).toEqual(['e1', 'e2']);
		expect(await getGroupCursor(db, 'g1')).toBe('c1');

		await syncGroup(db, remote, 'g1');
		expect(cursors).toEqual(['', 'c1']);
		expect(await getGroupCursor(db, 'g1')).toBe('c2');
	});

	it('collects every page before writing anything', async () => {
		const db = open();
		const seenWhilePulling: number[] = [];
		const pages = [
			page({
				cursor: 'a',
				hasMore: true,
				participants: [participant('alice', 'g1')],
				group: group('g1')
			}),
			page({ cursor: 'b', hasMore: true, expenses: [e1] }),
			page({ cursor: 'c', expenses: [e2] })
		];
		const remote = {
			async pullChanges() {
				seenWhilePulling.push(await db.expenses.count());
				return pages.shift()!;
			},
			async loadActivities() {
				return [];
			}
		} as unknown as RemoteSource;

		await syncGroup(db, remote, 'g1');
		expect(seenWhilePulling).toEqual([0, 0, 0]);
		expect(await db.expenses.count()).toBe(2);
		expect(await getGroupCursor(db, 'g1')).toBe('c');
	});

	it('merges later changes: updates, creates and deletes', async () => {
		const db = open();
		await syncGroup(db, scripted(first()).remote, 'g1');

		const renamed = { ...stamped(e1, '2026-02-01', 2), title: 'Renamed' };
		const e3 = expenseRow('e3', 'g1', 'alice', 300, ['alice']);
		const { remote } = scripted(
			page({
				cursor: 'c2',
				expenses: [renamed, e3],
				deleted: [{ collection: 'expenses', id: 'e2' }]
			})
		);
		await syncGroup(db, remote, 'g1');

		const rows = await db.expenses.toArray();
		expect(rows.map((e) => e.id).sort()).toEqual(['e1', 'e3']);
		expect(rows.find((e) => e.id === 'e1')?.title).toBe('Renamed');
	});

	it('drops participants and series the feed reports deleted', async () => {
		const db = open();
		await syncGroup(db, scripted(first()).remote, 'g1');
		await syncGroup(
			db,
			scripted(
				page({
					cursor: 'c2',
					deleted: [
						{ collection: 'participants', id: 'bob' },
						{ collection: 'recurring_series', id: 'nope' },
						{ collection: 'something_else', id: 'x' }
					]
				})
			).remote,
			'g1'
		);
		expect((await db.participants.toArray()).map((p) => p.id)).toEqual(['alice']);
	});

	it('replaces an expense’s documents with the ones it now has, and drops them with it', async () => {
		const db = open();
		await syncGroup(
			db,
			scripted(first({ documents: [doc('d1', 'e1'), doc('d2', 'e1'), doc('d3', 'e2')] })).remote,
			'g1'
		);

		await syncGroup(
			db,
			scripted(
				page({
					cursor: 'c2',
					expenses: [stamped(e1, '2026-02-01', 2)],
					documents: [doc('d2', 'e1')],
					deleted: [{ collection: 'expenses', id: 'e2' }]
				})
			).remote,
			'g1'
		);
		expect((await db.documents.toArray()).map((d) => d.id)).toEqual(['d2']);
	});

	it('does not write rows it already has when the feed re-reads its boundary', async () => {
		const db = open();
		await syncGroup(db, scripted(first()).remote, 'g1');

		let writes = 0;
		db.expenses.hook('updating', () => void writes++);
		db.expenses.hook('creating', () => void writes++);
		db.participants.hook('updating', () => void writes++);
		await syncGroup(
			db,
			scripted(
				page({ cursor: 'c1', expenses: [e1, e2], participants: [participant('alice', 'g1')] })
			).remote,
			'g1'
		);
		expect(writes).toBe(0);
	});

	it('makes the mirror equal to a fresh snapshot when the server asks for a resync', async () => {
		const db = open();
		await syncGroup(db, scripted(first({ documents: [doc('d1', 'e1')] })).remote, 'g1');

		const { remote, cursors } = scripted(
			page({ cursor: '', resyncRequired: true }),
			page({
				cursor: 'fresh',
				group: group('g1'),
				expenses: [e2],
				participants: [participant('alice', 'g1')]
			})
		);
		await syncGroup(db, remote, 'g1');

		expect(cursors).toEqual(['c1', '']);
		expect((await db.expenses.toArray()).map((e) => e.id)).toEqual(['e2']);
		expect((await db.participants.toArray()).map((p) => p.id)).toEqual(['alice']);
		expect(await db.documents.count()).toBe(0);
		expect(await getGroupCursor(db, 'g1')).toBe('fresh');
	});

	it('removes the group and its cursor when the server no longer shows it', async () => {
		const db = open();
		await syncGroup(db, scripted(first()).remote, 'g1');

		await syncGroup(db, scripted(null).remote, 'g1');
		expect(await db.groups.count()).toBe(0);
		expect(await db.expenses.count()).toBe(0);
		expect(await db.meta.get(groupCursorKey('g1'))).toBeUndefined();
	});

	it('keeps the mirror and the cursor when a pull fails', async () => {
		const db = open();
		await syncGroup(db, scripted(first()).remote, 'g1');
		const failing = {
			async pullChanges() {
				throw new Error('offline');
			}
		} as unknown as RemoteSource;

		await expect(syncGroup(db, failing, 'g1')).rejects.toThrow('offline');
		expect(await db.expenses.count()).toBe(2);
		expect(await getGroupCursor(db, 'g1')).toBe('c1');
	});

	it('does not touch another group', async () => {
		const db = open();
		await syncGroup(db, scripted(first()).remote, 'g1');
		await syncGroup(
			db,
			scripted(
				page({
					cursor: 'x1',
					group: group('g2'),
					expenses: [expenseRow('f1', 'g2', 'zed', 100, ['zed'])]
				})
			).remote,
			'g2'
		);
		await syncGroup(db, scripted(null).remote, 'g2');
		expect((await db.expenses.toArray()).map((e) => e.id).sort()).toEqual(['e1', 'e2']);
		expect(await getGroupCursor(db, 'g1')).toBe('c1');
	});
});
