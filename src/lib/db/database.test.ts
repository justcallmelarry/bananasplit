import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteMirror, deleteOtherMirrors, MirrorDb, SCHEMA_VERSIONS } from './database.js';
import { removeGroup, replaceActivities, replaceGroupRows, replaceOverview } from './write.js';
import { expenseRow, group, participant } from '../repo/test-support.js';
import type { GroupSnapshot, OverviewSnapshot } from './types.js';

const dbs: MirrorDb[] = [];
const open = (userId: string, versions = SCHEMA_VERSIONS) => {
	const db = new MirrorDb(userId, versions);
	dbs.push(db);
	return db;
};

afterEach(async () => {
	for (const db of dbs.splice(0)) db.close();
	await deleteOtherMirrors(null);
});

/** Stores a full snapshot of a group, as the first pull of the change feed does. */
async function replaceGroup(db: MirrorDb, snapshot: GroupSnapshot) {
	const { activities, ...rest } = snapshot;
	await replaceGroupRows(db, snapshot.group.id, { ...rest, deleted: [] }, 'cursor');
	await replaceActivities(db, snapshot.group.id, activities);
}

const snapshot = (id: string): GroupSnapshot => ({
	group: group(id),
	participants: [participant(`${id}-a`, id), participant(`${id}-b`, id)],
	expenses: [expenseRow(`${id}-e1`, id, `${id}-a`, 1000, [`${id}-a`, `${id}-b`])],
	series: [],
	activities: [],
	documents: []
});

const overview = (...ids: string[]): OverviewSnapshot => ({
	groups: ids.map((id) => group(id)),
	participants: ids.flatMap((id) => snapshot(id).participants),
	prefs: [],
	categories: [],
	summaries: ids.map((id) => ({ group: id, last_expense_date: '2026-03-01' }))
});

describe('mirror database', () => {
	it('keeps one database per user', async () => {
		const a = open('u1');
		const b = open('u2');
		await a.groups.put(group('g1'));
		expect(await b.groups.count()).toBe(0);
		expect(await Dexie.getDatabaseNames()).toEqual(
			expect.arrayContaining(['bananasplit:u1', 'bananasplit:u2'])
		);
	});

	it('survives a schema upgrade with its data and gains the outbox', async () => {
		const v1 = open('u1', SCHEMA_VERSIONS.slice(0, 1));
		await replaceGroup(v1, snapshot('g1'));
		v1.close();

		const v2 = open('u1', [
			...SCHEMA_VERSIONS,
			{
				version: SCHEMA_VERSIONS.length + 1,
				stores: { expenses: 'id, group, [group+expense_date], series, paid_by' },
				upgrade: (tx) =>
					tx
						.table('expenses')
						.toCollection()
						.modify((row) => {
							row.title = row.title.toUpperCase();
						})
			}
		]);
		const expenses = await v2.expenses.where('paid_by').equals('g1-a').toArray();
		expect(expenses.map((e) => e.title)).toEqual(['EXPENSE G1-E1']);
		expect(await v2.participants.count()).toBe(2);
		expect(await v2.groups.count()).toBe(1);
		expect(await v2.outbox.count()).toBe(0);
	});

	it('forgets the group cursors at version 6, so the next sync brings the expense numbers', async () => {
		const v5 = open('u1', SCHEMA_VERSIONS.slice(0, 5));
		await replaceGroup(v5, snapshot('g1'));
		await v5.meta.put({ key: 'initialized', value: '1' });
		v5.close();

		const v6 = open('u1');
		expect(await v6.meta.get('cursor:g1')).toBeUndefined();
		expect(await v6.meta.get('initialized')).toEqual({ key: 'initialized', value: '1' });
		expect(await v6.expenses.count()).toBe(1);
	});

	it('deletes a mirror and all other mirrors', async () => {
		open('u1');
		open('u2');
		await dbs[0].groups.put(group('g1'));
		await dbs[1].groups.put(group('g2'));
		dbs.forEach((d) => d.close());

		await deleteMirror('u1');
		expect(await Dexie.getDatabaseNames()).toEqual(['bananasplit:u2']);

		await deleteOtherMirrors('u2');
		expect(await Dexie.getDatabaseNames()).toEqual(['bananasplit:u2']);
		await deleteOtherMirrors(null);
		expect(await Dexie.getDatabaseNames()).toEqual([]);
	});

	it('leaves databases of other apps alone', async () => {
		const other = new Dexie('somebody-else');
		other.version(1).stores({ t: 'id' });
		await other.open();
		other.close();
		open('u1').close();
		await deleteOtherMirrors(null);
		expect(await Dexie.getDatabaseNames()).toEqual(['somebody-else']);
		await Dexie.delete('somebody-else');
	});
});

describe('replacing data', () => {
	it('replaces a group in one go and keeps other groups untouched', async () => {
		const db = open('u1');
		await replaceGroup(db, snapshot('g1'));
		await replaceGroup(db, snapshot('g2'));

		const next = snapshot('g1');
		next.expenses = [expenseRow('g1-e2', 'g1', 'g1-b', 500, ['g1-a'])];
		await replaceGroup(db, next);

		expect((await db.expenses.toArray()).map((e) => e.id).sort()).toEqual(['g1-e2', 'g2-e1']);
	});

	it('drops groups that vanished from the overview with all their data', async () => {
		const db = open('u1');
		await replaceOverview(db, overview('g1', 'g2'));
		await replaceGroup(db, snapshot('g1'));
		await replaceGroup(db, snapshot('g2'));

		await replaceOverview(db, overview('g2'));

		expect((await db.groups.toArray()).map((g) => g.id)).toEqual(['g2']);
		expect((await db.expenses.toArray()).map((e) => e.group)).toEqual(['g2']);
		expect((await db.participants.toArray()).every((p) => p.group === 'g2')).toBe(true);
	});

	it('keeps the summaries of the overview and drops them with the group', async () => {
		const db = open('u1');
		await replaceOverview(db, overview('g1', 'g2'));
		expect((await db.summaries.toArray()).map((s) => s.group).sort()).toEqual(['g1', 'g2']);

		await replaceOverview(db, overview('g2'));
		expect((await db.summaries.toArray()).map((s) => s.group)).toEqual(['g2']);

		await removeGroup(db, 'g2');
		expect(await db.summaries.count()).toBe(0);
	});

	it('keeps a waiting favourite through an overview refresh and drops it with the group', async () => {
		const db = open('u1');
		await replaceOverview(db, overview('g1', 'g2'));
		await db.pending_prefs.bulkPut([
			{ group: 'g1', favorite: true },
			{ group: 'g2', favorite: true }
		]);

		await replaceOverview(db, overview('g1'));
		expect(await db.pending_prefs.toArray()).toEqual([{ group: 'g1', favorite: true }]);
	});

	it('removes one group', async () => {
		const db = open('u1');
		await replaceGroup(db, snapshot('g1'));
		await replaceGroup(db, snapshot('g2'));
		await removeGroup(db, 'g1');
		expect((await db.groups.toArray()).map((g) => g.id)).toEqual(['g2']);
		expect(await db.expenses.where('group').equals('g1').count()).toBe(0);
	});
});
