/// <reference types="node" />
import 'fake-indexeddb/auto';
import type { RecordModel } from 'pocketbase';
import { afterEach, describe, expect, it } from 'vitest';
import { MirrorDb } from '#lib/db/database.js';
import { enqueueOp, listOps, patchOp, resolveConflict } from '#lib/db/outbox.js';
import type { ExpenseFormValues } from '#lib/schemas.js';
import { OutboxRunner } from '#lib/outbox/runner.js';
import type { NewOp } from '#lib/outbox/types.js';
import { getGroupCursor, groupCursorKey } from '#lib/db/write.js';
import { newRecordId } from '#lib/records.js';
import { PocketBaseRemote } from '#lib/repo/pb-remote.js';
import { syncGroup } from '#lib/repo/group-sync.js';
import { addGuest, createGroup, purgeExpense, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

// The client half of the sync protocol against a real server: the mirror is filled and kept
// current by `syncGroup` over `PocketBaseRemote`, the same code the app runs.

const dbs: MirrorDb[] = [];
let counter = 0;
const mirrorFor = (user: TestUser) => {
	const db = new MirrorDb(`${user.user.id}-${counter++}`);
	dbs.push(db);
	return { db, remote: new PocketBaseRemote(user.pb) };
};

afterEach(() => {
	for (const db of dbs.splice(0)) db.close();
});

const base = (groupId: string) => `/api/bananasplit/groups/${groupId}`;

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
		paidFor: [pa, pb, carol].map((p) => ({ participant: p.id, shares: 100 })),
		splitMode: 'EVENLY',
		...overrides
	});
	return { alice, bob, group, pa, pb, carol, body };
}

const create = (user: TestUser, groupId: string, body: Record<string, unknown>) =>
	user.pb.send<RecordModel>(`${base(groupId)}/expenses`, { method: 'POST', body });
const update = (user: TestUser, groupId: string, id: string, body: Record<string, unknown>) =>
	user.pb.send<RecordModel>(`${base(groupId)}/expenses/${id}`, { method: 'PUT', body });
const remove = (user: TestUser, groupId: string, id: string) =>
	user.pb.send(`${base(groupId)}/expenses/${id}`, { method: 'DELETE' });

/** A mirror's group in a form that can be compared with the server's. */
async function mirrored(db: MirrorDb, groupId: string) {
	const expenses = await db.expenses.where('group').equals(groupId).toArray();
	return {
		group: (({ name, rev }) => ({ name, rev }))((await db.groups.get(groupId))!),
		participants: (await db.participants.where('group').equals(groupId).toArray())
			.map(({ id, name, rev }) => ({ id, name, rev }))
			.sort((a, b) => (a.id < b.id ? -1 : 1)),
		expenses: expenses
			.map((e) => ({
				id: e.id,
				title: e.title,
				amount: e.amount,
				paid_by: e.paid_by,
				rev: e.rev,
				deleted_at: e.deleted_at ?? '',
				paid_for: e.paid_for
					.map(({ participant, shares, amount }) => ({ participant, shares, amount }))
					.sort((a, b) => (a.participant < b.participant ? -1 : 1))
			}))
			.sort((a, b) => (a.id < b.id ? -1 : 1))
	};
}

/** The same view, read straight from the server's collections. */
async function served(groupId: string) {
	const admin = await adminClient();
	const group = await admin.collection('groups').getOne(groupId);
	const participants = await admin
		.collection('participants')
		.getFullList({ filter: `group = "${groupId}"` });
	const expenses = await admin.collection('expenses').getFullList({
		filter: `group = "${groupId}"`,
		expand: 'expense_paid_for_via_expense'
	});
	return {
		group: { name: group.name, rev: group.rev },
		participants: participants
			.map(({ id, name, rev }) => ({ id, name, rev }))
			.sort((a, b) => (a.id < b.id ? -1 : 1)),
		expenses: expenses
			.map((e) => ({
				id: e.id,
				title: e.title,
				amount: e.amount,
				paid_by: e.paid_by,
				rev: e.rev,
				deleted_at: e.deleted_at as string,
				paid_for: (e.expand?.expense_paid_for_via_expense ?? [])
					.map(({ participant, shares, amount }: RecordModel) => ({ participant, shares, amount }))
					.sort((a: { participant: string }, b: { participant: string }) =>
						a.participant < b.participant ? -1 : 1
					)
			}))
			.sort((a, b) => (a.id < b.id ? -1 : 1))
	};
}

describe('the mirror over the change feed', () => {
	it('starts from a full snapshot equal to the server', async () => {
		const s = await setup();
		for (let i = 0; i < 3; i++) await create(s.alice, s.group.id, s.body({ title: `E${i}` }));
		const { db, remote } = mirrorFor(s.bob);

		await syncGroup(db, remote, s.group.id);

		expect(await mirrored(db, s.group.id)).toEqual(await served(s.group.id));
		expect(await getGroupCursor(db, s.group.id)).not.toBe('');
		expect(await db.activities.where('group').equals(s.group.id).count()).toBe(3);
	});

	it('follows creates, updates and deletes made by someone else', async () => {
		const s = await setup();
		const { db, remote } = mirrorFor(s.bob);
		const keep = await create(s.alice, s.group.id, s.body({ title: 'Keep' }));
		const doomed = await create(s.alice, s.group.id, s.body({ title: 'Doomed' }));
		await syncGroup(db, remote, s.group.id);

		await update(s.alice, s.group.id, keep.id, s.body({ title: 'Kept', amount: 3000 }));
		await remove(s.alice, s.group.id, doomed.id);
		const added = await create(s.alice, s.group.id, s.body({ title: 'Added' }));
		await syncGroup(db, remote, s.group.id);

		expect(await mirrored(db, s.group.id)).toEqual(await served(s.group.id));
		const rows = await db.expenses.toArray();
		expect(
			rows
				.filter((e) => !e.deleted_at)
				.map((e) => e.id)
				.sort()
		).toEqual([added.id, keep.id].sort());
		expect(rows.find((e) => e.id === doomed.id)?.deleted_at).not.toBe('');

		await purgeExpense(doomed.id);
		await syncGroup(db, remote, s.group.id);
		expect((await db.expenses.toArray()).map((e) => e.id)).not.toContain(doomed.id);
		expect(rows.find((e) => e.id === keep.id)).toMatchObject({
			title: 'Kept',
			amount: 3000,
			rev: 2
		});
	});

	it('follows participants and group changes', async () => {
		const s = await setup();
		const admin = await adminClient();
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);

		const dan = await addGuest(s.group, 'Dan');
		await admin.collection('participants').update(s.carol.id, { name: 'Carol B' });
		await admin.collection('groups').update(s.group.id, { name: 'Renamed' });
		await syncGroup(db, remote, s.group.id);
		expect(await mirrored(db, s.group.id)).toEqual(await served(s.group.id));

		await admin.collection('participants').delete(dan.id);
		await syncGroup(db, remote, s.group.id);
		expect(await mirrored(db, s.group.id)).toEqual(await served(s.group.id));
	});

	it('mirrors the documents attached to an expense', async () => {
		const s = await setup();
		const upload = async () => {
			const form = new FormData();
			form.set('group', s.group.id);
			form.set('file', tinyPng(), 'receipt.png');
			return s.alice.pb.collection('expense_documents').create(form);
		};
		const [d1, d2] = [await upload(), await upload()];
		const expense = await create(s.alice, s.group.id, s.body({ documents: [d1.id, d2.id] }));
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);
		expect(
			(await db.documents.where('expense').equals(expense.id).toArray()).map((d) => d.id).sort()
		).toEqual([d1.id, d2.id].sort());

		await update(s.alice, s.group.id, expense.id, s.body({ documents: [d1.id] }));
		await syncGroup(db, remote, s.group.id);
		expect((await db.documents.toArray()).map((d) => d.id)).toEqual([d1.id]);
	});

	it('does not rewrite what it already has on a poll with nothing new', async () => {
		const s = await setup();
		await create(s.alice, s.group.id, s.body());
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);

		let writes = 0;
		db.expenses.hook('updating', () => void writes++);
		db.expenses.hook('creating', () => void writes++);
		await syncGroup(db, remote, s.group.id);
		await syncGroup(db, remote, s.group.id);
		expect(writes).toBe(0);
	});

	it('drops a group the user was removed from', async () => {
		const s = await setup();
		const admin = await adminClient();
		await create(s.alice, s.group.id, s.body());
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);
		expect(await db.expenses.count()).toBe(1);

		await admin.collection('groups').update(s.group.id, { 'members-': s.bob.user.id });
		await syncGroup(db, remote, s.group.id);

		expect(await db.groups.count()).toBe(0);
		expect(await db.expenses.count()).toBe(0);
		expect(await db.meta.get(groupCursorKey(s.group.id))).toBeUndefined();
	});

	it('starts over when its cursor is older than the server remembers', async () => {
		const s = await setup();
		await create(s.alice, s.group.id, s.body({ title: 'Real' }));
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);

		// An expense the mirror still has but the server deleted long ago, under a cursor from 1970.
		const stray = (await db.expenses.toArray())[0];
		await db.expenses.put({ ...stray, id: 'strayexpense000', title: 'Stray' });
		await db.meta.put({ key: groupCursorKey(s.group.id), value: '1000.abc.1.1000' });

		await syncGroup(db, remote, s.group.id);
		expect((await db.expenses.toArray()).map((e) => e.title)).toEqual(['Real']);
		expect(await mirrored(db, s.group.id)).toEqual(await served(s.group.id));
	});
});

/** Small deterministic generator, so a failing run can be replayed from its seed. */
function random(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

describe('convergence', () => {
	for (const seed of [1, 2, 3]) {
		it(`two clients applying random operations and syncing converge to the server (seed ${seed})`, async () => {
			const s = await setup();
			const admin = await adminClient();
			const next = random(seed);
			const pick = <T>(items: T[]) => items[Math.floor(next() * items.length)];

			const clients = [mirrorFor(s.alice), mirrorFor(s.bob)];
			const users = [s.alice, s.bob];
			const people = [s.pa, s.pb, s.carol];
			const guests: RecordModel[] = [];
			const live = new Map<string, number>();

			for (let step = 0; step < 45; step++) {
				const roll = next();
				const user = pick(users);
				const inGroup = [...people, ...guests];
				if (roll < 0.35 || live.size === 0) {
					const payer = pick(inGroup);
					const paidFor = inGroup.filter(() => next() < 0.6);
					if (paidFor.length === 0) paidFor.push(payer);
					const row = await create(
						user,
						s.group.id,
						s.body({
							id: newRecordId(),
							title: `Expense ${step}`,
							amount: 100 + Math.floor(next() * 9900),
							paidBy: payer.id,
							paidFor: paidFor.map((p) => ({ participant: p.id, shares: 100 }))
						})
					);
					live.set(row.id, row.rev);
				} else if (roll < 0.6) {
					const id = pick([...live.keys()]);
					const row = await update(
						user,
						s.group.id,
						id,
						s.body({ title: `Edited ${step}`, amount: 100 + Math.floor(next() * 9900) })
					);
					live.set(id, row.rev);
				} else if (roll < 0.75) {
					const id = pick([...live.keys()]);
					await remove(user, s.group.id, id);
					live.delete(id);
					// Some are purged at once, so the feed also hands out tombstones (bananasplit#177).
					if (next() < 0.5) await purgeExpense(id);
				} else if (roll < 0.83) {
					await admin.collection('participants').update(pick(people).id, { name: `Name ${step}` });
				} else if (roll < 0.88) {
					await admin.collection('groups').update(s.group.id, { name: `Group ${step}` });
				} else if (roll < 0.94) {
					guests.push(await addGuest(s.group, `Guest ${step}`));
				} else if (guests.length > 0) {
					// Only a guest nobody has paid for or paid yet: removing others would remove their rows.
					const guest = guests[guests.length - 1];
					const used = await admin.collection('expense_paid_for').getFullList({
						filter: `participant = "${guest.id}"`
					});
					const paid = await admin.collection('expenses').getFullList({
						filter: `paid_by = "${guest.id}"`
					});
					if (used.length === 0 && paid.length === 0) {
						await admin.collection('participants').delete(guest.id);
						guests.pop();
					}
				}

				if (next() < 0.4) {
					const client = pick(clients);
					await syncGroup(client.db, client.remote, s.group.id);
				}
			}

			for (const client of clients) await syncGroup(client.db, client.remote, s.group.id);
			const truth = await served(s.group.id);
			expect(truth.expenses.filter((e) => !e.deleted_at).length).toBe(live.size);
			for (const client of clients) {
				expect(await mirrored(client.db, s.group.id)).toEqual(truth);
			}
		});
	}
});

describe('a session the server no longer accepts', () => {
	it('is not mistaken for a removed member: the mirror keeps its data and the 401 surfaces', async () => {
		const s = await setup();
		await create(s.alice, s.group.id, s.body());
		// As in the app (`#lib/pocketbase.ts`): a 401 must not drop the token, or the next request
		// would be a guest's and see no groups.
		s.bob.pb.autoClearAuthStore(false);
		const bob = mirrorFor(s.bob);
		await syncGroup(bob.db, bob.remote, s.group.id);
		expect(await bob.db.expenses.count()).toBe(1);

		const admin = await adminClient();
		await admin.collection('users').update(s.bob.user.id, {
			password: 'a-new-password-123',
			passwordConfirm: 'a-new-password-123'
		});

		await expect(syncGroup(bob.db, bob.remote, s.group.id)).rejects.toMatchObject({ status: 401 });
		await expect(bob.remote.loadOverview()).rejects.toMatchObject({ status: 401 });
		expect(await bob.db.expenses.count()).toBe(1);
		expect(await bob.db.groups.get(s.group.id)).toBeDefined();
	});
});

describe('the outbox against the real server', () => {
	const signals = { canSync: () => true, reachable: () => {}, authRejected: () => {} };
	const runnerFor = (db: MirrorDb, remote: PocketBaseRemote, userId: string) =>
		new OutboxRunner({ db, remote, userId, signals });
	const values = (s: Awaited<ReturnType<typeof setup>>, title: string) =>
		({
			expenseDate: '2026-09-01',
			title,
			category: '',
			amount: 1500,
			originalCurrency: '',
			paidBy: s.pa.id,
			paidFor: [s.pa, s.pb].map((p) => ({ participant: p.id, shares: 100 })),
			splitMode: 'EVENLY',
			saveDefaultSplittingOptions: false,
			isReimbursement: false,
			documents: [],
			notes: '',
			recurrenceRule: 'NONE'
		}) as unknown as ExpenseFormValues;
	const queue = (db: MirrorDb, op: Partial<NewOp> & Pick<NewOp, 'type' | 'group' | 'expense'>) =>
		enqueueOp(db, {
			opId: newRecordId(),
			payload: null,
			baseRev: null,
			title: 't',
			createdAt: Date.now(),
			...op
		});

	it('sends a create once, and a replay of it changes nothing', async () => {
		const s = await setup();
		const { db, remote } = mirrorFor(s.alice);
		const id = newRecordId();
		await queue(db, {
			type: 'create',
			group: s.group.id,
			expense: id,
			payload: values(s, 'Outbox dinner')
		});
		const [op] = await listOps(db);
		// the page died after the server had the request: the op is still queued as `syncing`
		await remote.createExpense(s.group.id, op.payload!, id);
		await patchOp(db, op.seq as number, { status: 'syncing', attempts: 1 });

		expect(await runnerFor(db, remote, 'x').kick()).toBe('drained');
		expect(await listOps(db)).toEqual([]);
		expect((await served(s.group.id)).expenses.filter((e) => e.id === id)).toHaveLength(1);
		expect((await db.expenses.get(id))?.paid_for.reduce((n, p) => n + p.amount, 0)).toBe(1500);
	});

	it('turns a stale edit into a conflict that carries the server copy, and resends on the new revision', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);

		await queue(db, {
			type: 'update',
			group: s.group.id,
			expense: created.id,
			payload: values(s, 'Bob edit'),
			baseRev: (await db.expenses.get(created.id))!.rev
		});
		await update(
			s.alice,
			s.group.id,
			created.id,
			s.body({ title: 'Alice edit', baseRev: created.rev })
		);

		await runnerFor(db, remote, 'x').kick();
		const [op] = await listOps(db);
		expect(op).toMatchObject({ status: 'conflict', conflict: { kind: 'stale' } });
		expect((op.conflict as { theirs: { title: string } }).theirs.title).toBe('Alice edit');

		await resolveConflict(db, op.seq as number, { kind: 'keep-mine' });
		await runnerFor(db, remote, 'x').kick();
		expect(await listOps(db)).toEqual([]);
		expect((await served(s.group.id)).expenses.find((e) => e.id === created.id)?.title).toBe(
			'Bob edit'
		);
	});

	it('reports an edit of a deleted expense as a conflict and finishes a delete of one', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		const { db, remote } = mirrorFor(s.bob);
		await syncGroup(db, remote, s.group.id);
		await queue(db, {
			type: 'update',
			group: s.group.id,
			expense: created.id,
			payload: values(s, 'Too late'),
			baseRev: created.rev
		});
		await remove(s.alice, s.group.id, created.id);

		await runnerFor(db, remote, 'x').kick();
		expect((await listOps(db))[0]).toMatchObject({
			status: 'conflict',
			conflict: { kind: 'deleted' }
		});
		await resolveConflict(db, (await listOps(db))[0].seq as number, { kind: 'take-theirs' });

		const other = await create(s.alice, s.group.id, s.body({ title: 'Other' }));
		await syncGroup(db, remote, s.group.id);
		await queue(db, { type: 'delete', group: s.group.id, expense: other.id, baseRev: other.rev });
		await remove(s.alice, s.group.id, other.id);
		await runnerFor(db, remote, 'x').kick();
		expect(await listOps(db)).toEqual([]);
	});
});
