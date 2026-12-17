/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { newRecordId } from '#lib/records.js';
import { addGuest, createExpense, createGroup, purgeExpense, type TestUser } from './fixtures.js';
import { adminClient, client, createUser, sql } from './harness.js';

type Failure = {
	status: number;
	data: Record<string, { code: string }>;
	body: Record<string, unknown>;
};

async function fails(promise: Promise<unknown>): Promise<Failure> {
	try {
		await promise;
	} catch (err) {
		if (!(err instanceof ClientResponseError)) throw err;
		return { status: err.status, data: err.response.data ?? {}, body: err.response };
	}
	throw new Error('expected the request to fail');
}

type Row = RecordModel & { updated: string; rev: number };
type Feed = {
	cursor: string;
	hasMore: boolean;
	resyncRequired: boolean;
	group: Row | null;
	participants: Row[];
	expenses: (Row & { expand?: Record<string, RecordModel[]> })[];
	series: Row[];
	deleted: { collection: string; id: string; rev: number }[];
};

const base = (groupId: string) => `/api/bananasplit/groups/${groupId}`;

function feed(user: TestUser, groupId: string, query: Record<string, string | number> = {}) {
	return user.pb.send<Feed>(`${base(groupId)}/changes`, { query });
}

/** Pulls pages until the feed is caught up, as a client does. */
async function pullAll(user: TestUser, groupId: string, cursor = '', limit = 100) {
	const pages: Feed[] = [];
	for (;;) {
		const page = await feed(user, groupId, { cursor, limit });
		pages.push(page);
		cursor = page.cursor;
		if (!page.hasMore) return { pages, cursor };
	}
}

async function setup() {
	const alice = await createUser(undefined, { name: 'Alice' });
	const bob = await createUser(undefined, { name: 'Bob' });
	const { group, participantOf } = await createGroup(alice, [bob]);
	const pa = participantOf[alice.user.id];
	const pb = participantOf[bob.user.id];
	const carol = await addGuest(group, 'Carol');
	const body = (overrides: Record<string, unknown> = {}) => ({
		expenseDate: '2026-09-01',
		title: 'Dinner',
		amount: 1000,
		paidBy: pa.id,
		paidFor: [
			{ participant: pa.id, shares: 100 },
			{ participant: pb.id, shares: 100 },
			{ participant: carol.id, shares: 100 }
		],
		splitMode: 'EVENLY',
		...overrides
	});
	return { alice, bob, group, pa, pb, carol, body };
}

const create = (u: TestUser, g: string, body: Record<string, unknown>) =>
	u.pb.send<RecordModel & { rev: number }>(`${base(g)}/expenses`, { method: 'POST', body });
const update = (u: TestUser, g: string, id: string, body: Record<string, unknown>) =>
	u.pb.send<RecordModel & { rev: number }>(`${base(g)}/expenses/${id}`, { method: 'PUT', body });
const remove = (u: TestUser, g: string, id: string, baseRev?: number) =>
	u.pb.send(`${base(g)}/expenses/${id}`, {
		method: 'DELETE',
		query: baseRev === undefined ? {} : { baseRev }
	});

describe('GET /api/bananasplit/groups/{groupId}/changes', () => {
	it('answers 401 anonymous, 403 unverified, 404 for outsiders and unknown groups', async () => {
		const s = await setup();
		expect((await fails(client().send(`${base(s.group.id)}/changes`, {}))).status).toBe(401);

		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(feed(unverified as TestUser, s.group.id))).status).toBe(403);

		const outsider = await createUser();
		expect((await fails(feed(outsider, s.group.id))).status).toBe(404);
		expect((await fails(feed(s.alice, newRecordId()))).status).toBe(404);
	});

	it('returns a full snapshot, paged, with paid-for rows and documents embedded', async () => {
		const s = await setup();
		for (let i = 0; i < 5; i++)
			await create(s.alice, s.group.id, s.body({ title: `Expense ${i}` }));

		const { pages } = await pullAll(s.bob, s.group.id, '', 4);
		expect(pages.length).toBeGreaterThan(1);
		expect(pages.slice(0, -1).every((p) => p.hasMore)).toBe(true);
		expect(pages.every((p) => p.resyncRequired === false)).toBe(true);
		expect(pages.every((p) => p.group === null || p.group.id === s.group.id)).toBe(true);

		const expenses = pages.flatMap((p) => p.expenses);
		expect(expenses.map((e) => e.title).sort()).toEqual([0, 1, 2, 3, 4].map((i) => `Expense ${i}`));
		for (const expense of expenses) {
			const rows = expense.expand?.expense_paid_for_via_expense ?? [];
			expect(rows).toHaveLength(3);
			expect(rows.reduce((sum: number, r: RecordModel) => sum + (r.amount as number), 0)).toBe(
				1000
			);
		}
		expect(pages.flatMap((p) => p.participants)).toHaveLength(3);
		expect(pages.filter((p) => p.group).length).toBe(1);
		expect(new Set(expenses.map((e) => e.id)).size).toBe(5);
	});

	it('hides the write hashes', async () => {
		const s = await setup();
		await create(s.alice, s.group.id, s.body());
		const page = await feed(s.alice, s.group.id);
		expect(page.expenses[0]).not.toHaveProperty('create_hash');
		expect(page.expenses[0]).not.toHaveProperty('write_hash');
	});

	it('returns creates, updates and deletes since a cursor', async () => {
		const s = await setup();
		const kept = await create(s.alice, s.group.id, s.body({ title: 'Kept' }));
		const doomed = await create(s.alice, s.group.id, s.body({ title: 'Doomed' }));
		const { cursor } = await pullAll(s.bob, s.group.id);

		const added = await create(s.alice, s.group.id, s.body({ title: 'Added' }));
		await update(s.alice, s.group.id, kept.id, s.body({ title: 'Kept, renamed', amount: 3000 }));
		await remove(s.alice, s.group.id, doomed.id);

		const page = await feed(s.bob, s.group.id, { cursor });
		const byId = new Map(page.expenses.map((e) => [e.id, e]));
		expect(byId.get(added.id)?.title).toBe('Added');
		expect(byId.get(kept.id)).toMatchObject({ title: 'Kept, renamed', rev: 2 });
		expect(byId.get(kept.id)?.expand?.expense_paid_for_via_expense).toHaveLength(3);
		// Soft-deleted (bananasplit#177): delivered as a row, a tombstone only once it is purged.
		expect(byId.get(doomed.id)).toMatchObject({ rev: 2 });
		expect(byId.get(doomed.id)?.deleted_at).not.toBe('');
		expect(page.deleted).toEqual([]);

		await purgeExpense(doomed.id);
		const purged = await feed(s.bob, s.group.id, { cursor: page.cursor });
		expect(purged.expenses.map((e) => e.id)).not.toContain(doomed.id);
		expect(purged.deleted).toEqual([{ collection: 'expenses', id: doomed.id, rev: 2 }]);
	});

	it('hands out a cursor that re-reads its last millisecond, and nothing else', async () => {
		const s = await setup();
		const one = await create(s.alice, s.group.id, s.body());
		const first = await pullAll(s.alice, s.group.id);
		const again = await feed(s.alice, s.group.id, { cursor: first.cursor });
		// Only the boundary: the newest change is delivered again, older ones are not.
		expect(again.expenses.map((e) => e.id)).toEqual([one.id]);
		expect(again.participants).toEqual([]);
		expect(again.hasMore).toBe(false);
		const twice = await feed(s.alice, s.group.id, { cursor: again.cursor });
		expect(twice.expenses.map((e) => e.id)).toEqual([one.id]);
	});

	it('loses no change when rows share an updated millisecond', async () => {
		const s = await setup();
		const admin = await adminClient();
		const ids: string[] = [];
		for (let i = 0; i < 6; i++)
			ids.push((await create(s.alice, s.group.id, s.body({ title: `E${i}` }))).id);

		const stamp = '2026-10-01 12:00:00.123Z';
		for (const id of ids) sql('UPDATE expenses SET updated = ? WHERE id = ?', stamp, id);
		// Put the whole group in that millisecond, so the last change of the feed is inside it too.
		sql('UPDATE groups SET updated = ? WHERE id = ?', stamp, s.group.id);
		sql('UPDATE participants SET updated = ? WHERE "group" = ?', stamp, s.group.id);
		const after = await Promise.all(ids.map((id) => admin.collection('expenses').getOne(id)));
		expect(new Set(after.map((e) => e.updated))).toEqual(new Set([stamp]));

		// One row at a time over a single shared millisecond: every row arrives exactly via the cursor.
		const seen: string[] = [];
		let cursor = '';
		for (let guard = 0; guard < 40; guard++) {
			const page = await feed(s.alice, s.group.id, { cursor, limit: 1 });
			seen.push(...page.expenses.map((e) => e.id));
			cursor = page.cursor;
			if (!page.hasMore) break;
		}
		expect(new Set(seen)).toEqual(new Set(ids));

		// A row that lands in that same millisecond after the client caught up is still delivered.
		const late = await create(s.alice, s.group.id, s.body({ title: 'Late' }));
		sql('UPDATE expenses SET updated = ? WHERE id = ?', stamp, late.id);
		const page = await feed(s.alice, s.group.id, { cursor });
		expect(page.expenses.map((e) => e.id)).toContain(late.id);
	});

	it('pages in order and finishes even when a whole page shares one millisecond', async () => {
		const s = await setup();
		const admin = await adminClient();
		const ids: string[] = [];
		for (let i = 0; i < 5; i++)
			ids.push((await create(s.alice, s.group.id, s.body({ title: `E${i}` }))).id);
		for (const id of ids) {
			sql('UPDATE expenses SET updated = ? WHERE id = ?', '2026-10-01 12:00:00.000Z', id);
		}
		await pullAll(s.alice, s.group.id, '', 2);
		const { pages } = await pullAll(s.alice, s.group.id, '', 2);
		expect(pages.flatMap((p) => p.expenses.map((e) => e.id)).sort()).toEqual([...ids].sort());
	});

	it('reports participant and group changes, and bumps their rev', async () => {
		const s = await setup();
		const admin = await adminClient();
		const { cursor } = await pullAll(s.alice, s.group.id);
		const guestBefore = await admin.collection('participants').getOne(s.carol.id);
		await admin.collection('participants').update(s.carol.id, { name: 'Carol B' });
		await admin.collection('groups').update(s.group.id, { name: 'Renamed' });

		const page = await feed(s.alice, s.group.id, { cursor });
		expect(page.participants.find((p) => p.id === s.carol.id)).toMatchObject({
			name: 'Carol B',
			rev: guestBefore.rev + 1
		});
		expect(page.group).toMatchObject({ id: s.group.id, name: 'Renamed' });
		expect(page.group?.rev).toBe(s.group.rev + 1);
	});

	it('reports a deleted participant', async () => {
		const s = await setup();
		const admin = await adminClient();
		const extra = await addGuest(s.group, 'Dan');
		const { cursor } = await pullAll(s.alice, s.group.id);
		await admin.collection('participants').delete(extra.id);
		const page = await feed(s.alice, s.group.id, { cursor });
		expect(page.deleted).toEqual([{ collection: 'participants', id: extra.id, rev: 0 }]);
	});

	it('rejects a malformed cursor or limit', async () => {
		const s = await setup();
		const bad = await fails(feed(s.alice, s.group.id, { cursor: 'not-a-cursor' }));
		expect([bad.status, bad.data.cursor?.code]).toEqual([400, 'invalid']);
		for (const limit of ['0', '501', 'x']) {
			const failure = await fails(feed(s.alice, s.group.id, { limit }));
			expect([failure.status, failure.data.limit?.code]).toEqual([400, 'invalid']);
		}
	});

	it('asks for a resync when the cursor is older than the tombstone retention', async () => {
		const s = await setup();
		const stale = await feed(s.alice, s.group.id, { cursor: '1000.abc.1.1000' });
		expect(stale).toMatchObject({ resyncRequired: true, cursor: '', expenses: [], deleted: [] });

		const issued = await feed(s.alice, s.group.id);
		expect(issued.resyncRequired).toBe(false);
	});
});

describe('removed members', () => {
	it('hears about a removed group in /sync/groups and gets 403 on its feed', async () => {
		const s = await setup();
		const admin = await adminClient();
		const other = await createGroup(s.alice, [s.bob]);

		const before = await s.bob.pb.send<{ groups: { id: string }[]; removedGroups: unknown[] }>(
			'/api/bananasplit/sync/groups',
			{}
		);
		expect(before.groups.map((g) => g.id).sort()).toEqual([s.group.id, other.group.id].sort());
		expect(before.removedGroups).toEqual([]);

		await admin.collection('groups').update(s.group.id, { 'members-': s.bob.user.id });

		const after = await s.bob.pb.send<{
			groups: { id: string; rev: number; name: string; updated: string }[];
			removedGroups: { id: string; removedAt: string }[];
		}>('/api/bananasplit/sync/groups', {});
		expect(after.groups.map((g) => g.id)).toEqual([other.group.id]);
		expect(after.groups[0]).toMatchObject({ name: 'Test group', rev: 0 });
		expect(after.removedGroups.map((g) => g.id)).toEqual([s.group.id]);

		expect((await fails(feed(s.bob, s.group.id))).status).toBe(403);
		// Someone who never belonged still gets the plain 404.
		expect((await fails(feed(await createUser(), s.group.id))).status).toBe(404);
	});

	it('stops listing a group as removed once the user is back in it', async () => {
		const s = await setup();
		const admin = await adminClient();
		await admin.collection('groups').update(s.group.id, { 'members-': s.bob.user.id });
		await admin.collection('groups').update(s.group.id, { 'members+': s.bob.user.id });
		const result = await s.bob.pb.send<{ removedGroups: unknown[] }>(
			'/api/bananasplit/sync/groups',
			{}
		);
		expect(result.removedGroups).toEqual([]);
		expect((await feed(s.bob, s.group.id)).resyncRequired).toBe(false);
	});

	it('tells every member of a deleted group that it is gone', async () => {
		const s = await setup();
		const admin = await adminClient();
		await admin.collection('groups').delete(s.group.id);
		for (const user of [s.alice, s.bob]) {
			const result = await user.pb.send<{ groups: unknown[]; removedGroups: { id: string }[] }>(
				'/api/bananasplit/sync/groups',
				{}
			);
			expect(result.groups).toEqual([]);
			expect(result.removedGroups.map((g) => g.id)).toEqual([s.group.id]);
		}
	});

	it('requires a verified account', async () => {
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(unverified.pb.send('/api/bananasplit/sync/groups', {}))).status).toBe(403);
	});
});

describe('idempotent writes', () => {
	it('replays a create with the same id, caller and payload', async () => {
		const s = await setup();
		const id = newRecordId();
		const first = await create(s.alice, s.group.id, s.body({ id }));
		const again = await create(s.alice, s.group.id, s.body({ id }));
		expect(again.id).toBe(first.id);
		expect(again.rev).toBe(1);
		const admin = await adminClient();
		expect(
			await admin.collection('expenses').getFullList({ filter: `group = "${s.group.id}"` })
		).toHaveLength(1);
		expect(
			await admin.collection('activities').getFullList({
				filter: `group = "${s.group.id}" && activity_type = "CREATE_EXPENSE"`
			})
		).toHaveLength(1);
	});

	it('answers a replayed create with the expense as it is now, after later edits', async () => {
		const s = await setup();
		const id = newRecordId();
		await create(s.alice, s.group.id, s.body({ id }));
		await update(s.alice, s.group.id, id, s.body({ title: 'Edited' }));
		const again = await create(s.alice, s.group.id, s.body({ id }));
		expect(again).toMatchObject({ title: 'Edited', rev: 2 });
	});

	it('conflicts when the same id comes with another payload, caller or group', async () => {
		const s = await setup();
		const id = newRecordId();
		await create(s.alice, s.group.id, s.body({ id }));

		const other = await fails(create(s.alice, s.group.id, s.body({ id, amount: 2000 })));
		expect([other.status, other.data.id?.code]).toEqual([409, 'taken']);

		const bob = await fails(create(s.bob, s.group.id, s.body({ id })));
		expect([bob.status, bob.data.id?.code]).toEqual([409, 'taken']);

		const second = await createGroup(s.alice);
		const pa2 = second.participantOf[s.alice.user.id];
		const elsewhere = await fails(
			create(s.alice, second.group.id, {
				...s.body({ id }),
				paidBy: pa2.id,
				paidFor: [{ participant: pa2.id, shares: 100 }]
			})
		);
		expect([elsewhere.status, elsewhere.data.id?.code]).toEqual([409, 'taken']);
	});

	it('treats a payload with its rows in another order as the same write', async () => {
		const s = await setup();
		const id = newRecordId();
		const body = s.body({ id });
		await create(s.alice, s.group.id, body);
		const reordered = { ...body, paidFor: [...(body.paidFor as unknown[])].reverse() };
		expect((await create(s.alice, s.group.id, reordered)).id).toBe(id);
	});

	it('does not resurrect an expense that was created and then deleted', async () => {
		const s = await setup();
		const id = newRecordId();
		await create(s.alice, s.group.id, s.body({ id }));
		await remove(s.alice, s.group.id, id);
		const again = await fails(create(s.alice, s.group.id, s.body({ id })));
		expect([again.status, again.data.id?.code]).toEqual([409, 'deleted']);
	});

	it('replays a create that carries an external id', async () => {
		const s = await setup();
		const id = newRecordId();
		const body = s.body({ id, externalSource: 'bank', externalId: 'tx-1' });
		await create(s.alice, s.group.id, body);
		const replay = (await create(s.alice, s.group.id, body)) as unknown as {
			status: string;
			expense: { id: string };
		};
		expect([replay.status, replay.expense.id]).toEqual(['exists', id]);
	});

	it('replays a delete: already deleted is a success, an id that never existed is a 404', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		await remove(s.alice, s.group.id, created.id);
		await remove(s.alice, s.group.id, created.id);
		await remove(s.bob, s.group.id, created.id);
		expect((await fails(remove(s.alice, s.group.id, newRecordId()))).status).toBe(404);

		const outsider = await createUser();
		expect((await fails(remove(outsider, s.group.id, created.id))).status).toBe(404);
	});

	it('replays an update that carries the revision it was based on', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		const edit = s.body({ title: 'Edited', baseRev: 1 });
		const first = await update(s.alice, s.group.id, created.id, edit);
		const again = await update(s.alice, s.group.id, created.id, edit);
		expect(first.rev).toBe(2);
		expect(again).toMatchObject({ title: 'Edited', rev: 2 });
	});
});

describe('optimistic concurrency', () => {
	it('updates when baseRev is current, and still overwrites without one', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		expect((await update(s.alice, s.group.id, created.id, s.body({ baseRev: 1 }))).rev).toBe(2);
		expect((await update(s.alice, s.group.id, created.id, s.body({ title: 'No base' }))).rev).toBe(
			3
		);
	});

	it('answers 409 with the server copy when the revision is stale', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		await update(s.bob, s.group.id, created.id, s.body({ title: 'Bob was here', baseRev: 1 }));

		const failure = await fails(
			update(s.alice, s.group.id, created.id, s.body({ title: 'Alice was here', baseRev: 1 }))
		);
		expect(failure.status).toBe(409);
		expect(failure.data.baseRev.code).toBe('stale');
		expect(failure.body.current).toMatchObject({ id: created.id, title: 'Bob was here', rev: 2 });
		const admin = await adminClient();
		expect((await admin.collection('expenses').getOne(created.id)).title).toBe('Bob was here');
	});

	it('refuses a delete of an expense edited since, and deletes with the current revision', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		await update(s.bob, s.group.id, created.id, s.body({ title: 'Edited', baseRev: 1 }));

		const failure = await fails(remove(s.alice, s.group.id, created.id, 1));
		expect([failure.status, failure.data.baseRev.code]).toEqual([409, 'stale']);
		expect(failure.body.current).toMatchObject({ title: 'Edited', rev: 2 });

		await remove(s.alice, s.group.id, created.id, 2);
		const admin = await adminClient();
		expect((await admin.collection('expenses').getOne(created.id)).deleted_at).not.toBe('');
	});

	it('reports an edit of a deleted expense as a delete conflict, not a missing one', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		await remove(s.bob, s.group.id, created.id);

		const failure = await fails(update(s.alice, s.group.id, created.id, s.body({ baseRev: 1 })));
		expect([failure.status, failure.data.expense.code]).toEqual([409, 'deleted']);
		await purgeExpense(created.id);
		const gone = await fails(update(s.alice, s.group.id, created.id, s.body({ baseRev: 1 })));
		expect([gone.status, gone.data.expense.code]).toEqual([409, 'deleted']);
		expect((await fails(update(s.alice, s.group.id, created.id, s.body()))).status).toBe(404);
	});

	it('validates baseRev', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		for (const baseRev of [0, -1, 1.5, 'x', true]) {
			const failure = await fails(update(s.alice, s.group.id, created.id, s.body({ baseRev })));
			expect([failure.status, failure.data.baseRev?.code]).toEqual([400, 'invalid']);
		}
		const bad = await fails(remove(s.alice, s.group.id, created.id, 0));
		expect([bad.status, bad.data.baseRev?.code]).toEqual([400, 'invalid']);
	});
});

describe('tombstones', () => {
	it('is written with the delete and carries the external key', async () => {
		const s = await setup();
		const admin = await adminClient();
		const { expense: created } = (await create(
			s.alice,
			s.group.id,
			s.body({ externalSource: 'bank', externalId: 'tx-9' })
		)) as unknown as { expense: { id: string } };
		await remove(s.alice, s.group.id, created.id);
		await purgeExpense(created.id);
		const [tombstone] = await admin.collection('tombstones').getFullList({
			filter: `record_id = "${created.id}"`
		});
		expect(tombstone).toMatchObject({
			collection: 'expenses',
			group: s.group.id,
			rev: 2,
			external_source: 'bank',
			external_id: 'tx-9'
		});
	});

	it('is writable and readable by nobody but a superuser', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		await remove(s.alice, s.group.id, created.id);
		expect((await fails(s.alice.pb.collection('tombstones').getFullList())).status).toBe(403);
		expect(
			(await fails(s.alice.pb.collection('tombstones').create({ collection: 'x', record_id: 'y' })))
				.status
		).toBe(403);
	});

	it('purges plain tombstones past their retention and keeps external ones longer', async () => {
		const s = await setup();
		const admin = await adminClient();
		const daysAgo = (days: number) =>
			new Date(Date.now() - days * 86_400_000).toISOString().replace('T', ' ');
		const make = (fields: Record<string, unknown>) =>
			admin.collection('tombstones').create({
				collection: 'expenses',
				record_id: newRecordId(),
				group: s.group.id,
				...fields
			});
		const oldPlain = await make({ deleted_at: daysAgo(120) });
		const freshPlain = await make({ deleted_at: daysAgo(10) });
		const oldExternal = await make({ deleted_at: daysAgo(120), external_id: 'tx-1' });
		const ancientExternal = await make({ deleted_at: daysAgo(400), external_id: 'tx-2' });

		await admin.send('/api/crons/purgeTombstones', { method: 'POST' });

		// The job runs in the background.
		let left: string[] = [];
		for (let attempt = 0; attempt < 50; attempt++) {
			left = (await admin.collection('tombstones').getFullList()).map((t) => t.id);
			if (!left.includes(oldPlain.id) && !left.includes(ancientExternal.id)) break;
			await new Promise((r) => setTimeout(r, 100));
		}
		expect(left).toContain(freshPlain.id);
		expect(left).toContain(oldExternal.id);
		expect(left).not.toContain(oldPlain.id);
		expect(left).not.toContain(ancientExternal.id);
	});
});
