/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { createGroup, type TestUser } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

/** Per-group expense numbers (bananasplit#192) and their copy on the log (bananasplit#176). */

async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const { group, participantOf } = await createGroup(owner);
	const olive = participantOf[owner.user.id];
	const url = `/api/bananasplit/groups/${group.id}/expenses`;
	const body = (overrides: Record<string, unknown> = {}) => ({
		expenseDate: '2026-02-03',
		title: 'Groceries',
		amount: 1200,
		paidBy: olive.id,
		paidFor: [{ participant: olive.id, shares: 100 }],
		splitMode: 'EVENLY',
		...overrides
	});
	const create = (overrides: Record<string, unknown> = {}, user: TestUser = owner) =>
		user.pb.send<RecordModel>(url, { method: 'POST', body: body(overrides) });
	const remove = (id: string) => owner.pb.send(`${url}/${id}`, { method: 'DELETE' });
	return { owner, group, url, body, create, remove };
}

async function activities(groupId: string, type: string) {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: admin.filter('group = {:g} && activity_type = {:t}', { g: groupId, t: type }),
		sort: 'time,id'
	});
}

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (err) {
		if (err instanceof ClientResponseError) return err;
		throw err;
	}
	throw new Error('expected the request to fail');
}

describe('expense numbers', () => {
	it('count from 1 in each group', async () => {
		const a = await setup();
		const b = await setup();
		expect((await a.create()).number).toBe(1);
		expect((await a.create()).number).toBe(2);
		expect((await b.create()).number).toBe(1);
		expect((await a.create()).number).toBe(3);
	});

	it('never hand out a deleted expense’s number again', async () => {
		const s = await setup();
		await s.create();
		const second = await s.create();
		await s.remove(second.id);
		expect((await s.create()).number).toBe(3);
	});

	it('are unique when many expenses are created at once', async () => {
		const s = await setup();
		const created = await Promise.all(
			Array.from({ length: 12 }, (_, i) =>
				s.owner.pb.send<RecordModel>(s.url, {
					method: 'POST',
					body: s.body({ title: `Item ${i}` }),
					requestKey: null
				})
			)
		);
		expect(created.map((e) => e.number).sort((x, y) => x - y)).toEqual(
			Array.from({ length: 12 }, (_, i) => i + 1)
		);
	});

	it('a replayed create keeps its number and a refused one uses none', async () => {
		const s = await setup();
		const id = 'replayid0000001';
		const first = await s.create({ id });
		const again = await s.create({ id });
		expect(again).toMatchObject({ id, number: first.number });
		expect((await failure(s.create({ amount: 0 }))).status).toBe(400);
		expect((await s.create()).number).toBe(first.number + 1);
	});

	it('cannot be chosen or changed by a client', async () => {
		const s = await setup();
		const expense = await s.create({ number: 99 });
		expect(expense.number).toBe(1);
		await s.owner.pb.send(`${s.url}/${expense.id}`, {
			method: 'PUT',
			body: s.body({ number: 42, title: 'Groceries again' })
		});
		const admin = await adminClient();
		expect((await admin.collection('expenses').getOne(expense.id)).number).toBe(1);

		const group = await s.owner.pb.collection('groups').getOne(s.group.id);
		expect(group).not.toHaveProperty('last_expense_number');
		// A hidden field is dropped from a client's body (the rule guards it as well).
		await s.owner.pb
			.collection('groups')
			.update(s.group.id, { last_expense_number: 0 })
			.catch(() => undefined);
		expect((await admin.collection('groups').getOne(s.group.id)).last_expense_number).toBe(1);
		const sneaky = await s.owner.pb
			.collection('groups')
			.create({
				name: 'Sneaky',
				currency: '€',
				owner: s.owner.user.id,
				members: [s.owner.user.id],
				last_expense_number: 5
			})
			.catch(() => null);
		if (sneaky) {
			expect((await admin.collection('groups').getOne(sneaky.id)).last_expense_number).toBe(0);
		}
		expect((await s.create()).number).toBe(2);
	});

	it('leave the group record alone, so devices are not sent the group on every expense', async () => {
		const s = await setup();
		const admin = await adminClient();
		const before = await admin.collection('groups').getOne(s.group.id);
		await s.create();
		const after = await admin.collection('groups').getOne(s.group.id);
		expect(after).toMatchObject({ rev: before.rev, updated: before.updated });
		expect(after.last_expense_number).toBe(1);
	});

	it('stay above every stored number even if the counter was written back', async () => {
		const s = await setup();
		await s.create();
		await s.create();
		const admin = await adminClient();
		await admin.collection('groups').update(s.group.id, { last_expense_number: 0 });
		expect((await s.create()).number).toBe(3);
	});
});

describe('activity entries keep the expense number', () => {
	it('on create, edit and delete, also once the expense is gone', async () => {
		const s = await setup();
		await s.create();
		const expense = await s.create();
		await s.owner.pb.send(`${s.url}/${expense.id}`, {
			method: 'PUT',
			body: s.body({ amount: 1300 })
		});
		await s.remove(expense.id);
		for (const type of ['CREATE_EXPENSE', 'UPDATE_EXPENSE', 'DELETE_EXPENSE']) {
			const rows = (await activities(s.group.id, type)).filter((a) => a.expense === expense.id);
			expect(rows.map((a) => a.expense_number)).toEqual([2]);
		}
	});

	it('not on entries without an expense', async () => {
		const s = await setup();
		await s.owner.pb.send(`/api/bananasplit/groups/${s.group.id}/invite/regenerate`, {
			method: 'POST'
		});
		const [row] = await activities(s.group.id, 'INVITE_REGENERATED');
		expect(row.expense_number).toBe(0);
	});
});
