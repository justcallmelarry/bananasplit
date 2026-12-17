/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { createGroup, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, createUser, restartPocketBase, sql } from './harness.js';

// Soft-deleted expenses (bananasplit#177): a delete keeps the expense, restorable, out of every
// figure, until the daily purge removes it for good.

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

const DAY = 24 * 60 * 60 * 1000;
const dateValue = (ms: number) => new Date(ms).toISOString().replace('T', ' ');
const parse = (value: string) => Date.parse(value.replace(' ', 'T'));

const expensesUrl = (groupId: string) => `/api/bananasplit/groups/${groupId}/expenses`;
const expenseUrl = (groupId: string, id: string) => `${expensesUrl(groupId)}/${id}`;

async function world() {
	const alice = await createUser(undefined, { name: 'Alice' });
	const bob = await createUser(undefined, { name: 'Bob' });
	const made = await createGroup(alice, [bob]);
	const pa = made.participantOf[alice.user.id].id;
	const pb = made.participantOf[bob.user.id].id;
	const body = (overrides: Record<string, unknown> = {}) => ({
		expenseDate: '2026-09-01',
		title: 'Dinner',
		amount: 1000,
		paidBy: pa,
		paidFor: [
			{ participant: pa, shares: 100 },
			{ participant: pb, shares: 100 }
		],
		splitMode: 'EVENLY',
		...overrides
	});
	const create = (user: TestUser, overrides: Record<string, unknown> = {}) =>
		user.pb.send<RecordModel>(expensesUrl(made.group.id), {
			method: 'POST',
			body: body(overrides)
		});
	const remove = (user: TestUser, id: string) =>
		user.pb.send(expenseUrl(made.group.id, id), { method: 'DELETE' });
	const restore = (user: TestUser, id: string) =>
		user.pb.send<RecordModel>(`${expenseUrl(made.group.id, id)}/restore`, { method: 'POST' });
	return { alice, bob, pa, pb, body, create, remove, restore, ...made };
}

const getExpense = async (id: string) => (await adminClient()).collection('expenses').getOne(id);
const exists = (id: string) =>
	getExpense(id).then(
		() => true,
		() => false
	);

async function activities(groupId: string, type: string) {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: admin.filter('group = {:g} && activity_type = {:t}', { g: groupId, t: type })
	});
}

async function until(check: () => Promise<boolean>, what: string) {
	for (let attempt = 0; attempt < 100; attempt++) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`timed out waiting for ${what}`);
}

async function expireNow(expenseId: string) {
	const admin = await adminClient();
	await admin.collection('expenses').update(expenseId, { purge_at: dateValue(Date.now() - 1000) });
}

async function runPurge() {
	const admin = await adminClient();
	await admin.send('/api/crons/purgeDeletedExpenses', { method: 'POST', requestKey: null });
}

describe('deleting an expense', () => {
	it('keeps it, marked deleted, to be purged a grace period later', async () => {
		await restartPocketBase({ EXPENSE_DELETION_GRACE_DAYS: '7' });
		const w = await world();
		const expense = await w.create(w.alice);
		const before = Date.now();
		await w.remove(w.bob, expense.id);

		const stored = await getExpense(expense.id);
		expect(parse(stored.deleted_at)).toBeGreaterThanOrEqual(before - 1000);
		expect(parse(stored.purge_at) - parse(stored.deleted_at)).toBe(7 * DAY);

		// A second delete, a replay, changes nothing.
		await w.remove(w.bob, expense.id);
		expect((await getExpense(expense.id)).rev).toBe(stored.rev);
		await restartPocketBase();
	});

	it('refuses an edit of a deleted expense as deleted, with the expense to restore', async () => {
		const w = await world();
		const expense = await w.create(w.alice);
		await w.remove(w.bob, expense.id);
		const failure = await fails(
			w.alice.pb.send(expenseUrl(w.group.id, expense.id), {
				method: 'PUT',
				body: { ...w.body({ title: 'Edited' }), baseRev: expense.rev }
			})
		);
		expect(failure.status).toBe(409);
		expect(failure.data.expense.code).toBe('deleted');
		expect((failure.body.current as RecordModel).id).toBe(expense.id);
		expect((await getExpense(expense.id)).title).toBe('Dinner');
	});

	it('leaves it out of the list for scripts, the balances and the groups summary', async () => {
		const w = await world();
		const kept = await w.create(w.alice, { expenseDate: '2026-08-01', amount: 400 });
		const gone = await w.create(w.alice, { expenseDate: '2026-09-15', amount: 2000 });
		await w.remove(w.alice, gone.id);

		const list = await w.bob.pb.send<{ items: RecordModel[] }>(expensesUrl(w.group.id), {});
		expect(list.items.map((e) => e.id)).toEqual([kept.id]);

		const balances = await w.bob.pb.send<{ groups: { groupId: string; balance: number }[] }>(
			'/api/bananasplit/balances/me',
			{}
		);
		expect(balances.groups.find((g) => g.groupId === w.group.id)?.balance).toBe(-200);

		const summary = await w.bob.pb.send<{ groups: { id: string; lastExpenseDate: string }[] }>(
			'/api/bananasplit/groups/summary',
			{}
		);
		expect(summary.groups.find((g) => g.id === w.group.id)?.lastExpenseDate).toBe('2026-08-01');
	});

	it('delivers it through the change feed with its dates', async () => {
		const w = await world();
		const expense = await w.create(w.alice);
		const first = await w.bob.pb.send<{ cursor: string }>(
			`/api/bananasplit/groups/${w.group.id}/changes`,
			{}
		);
		await w.remove(w.alice, expense.id);
		const next = await w.bob.pb.send<{ expenses: RecordModel[]; deleted: unknown[] }>(
			`/api/bananasplit/groups/${w.group.id}/changes`,
			{ query: { cursor: first.cursor } }
		);
		expect(next.deleted).toEqual([]);
		expect(next.expenses).toHaveLength(1);
		expect(next.expenses[0].deleted_at).not.toBe('');
		expect(next.expenses[0].purge_at).not.toBe('');
	});

	it('keeps a participant it names from being removed until it is purged', async () => {
		const w = await world();
		const guest = await (
			await adminClient()
		)
			.collection('participants')
			.create({ group: w.group.id, name: 'Carol' });
		const expense = await w.create(w.alice, {
			paidFor: [{ participant: guest.id, shares: 100 }]
		});
		await w.remove(w.alice, expense.id);
		const participant = `/api/bananasplit/groups/${w.group.id}/participants/${guest.id}`;
		expect((await fails(w.alice.pb.send(participant, { method: 'DELETE' }))).status).toBe(409);

		await expireNow(expense.id);
		await runPurge();
		await until(async () => !(await exists(expense.id)), 'the purge');
		await w.alice.pb.send(participant, { method: 'DELETE' });
	});
});

describe('POST .../expenses/{expenseId}/restore', () => {
	it('brings the expense back for any member, logs it, and changes nothing a second time', async () => {
		const w = await world();
		const expense = await w.create(w.alice);
		await w.remove(w.alice, expense.id);
		const restored = await w.restore(w.bob, expense.id);

		expect(restored).toMatchObject({ id: expense.id, deleted_at: '', purge_at: '' });
		expect(restored.rev).toBe(expense.rev + 2);
		expect(restored.expand?.expense_paid_for_via_expense).toHaveLength(2);
		const [logged] = await activities(w.group.id, 'RESTORE_EXPENSE');
		expect(logged).toMatchObject({
			user: w.bob.user.id,
			participant: w.pb,
			expense: expense.id,
			data: 'Dinner'
		});

		const again = await w.restore(w.bob, expense.id);
		expect(again.rev).toBe(restored.rev);
		expect(await activities(w.group.id, 'RESTORE_EXPENSE')).toHaveLength(1);

		const list = await w.bob.pb.send<{ items: RecordModel[] }>(expensesUrl(w.group.id), {});
		expect(list.items.map((e) => e.id)).toEqual([expense.id]);
	});

	it('refuses once the purge date has passed, whether or not the purge has run', async () => {
		const w = await world();
		const expense = await w.create(w.alice);
		await w.remove(w.alice, expense.id);
		await expireNow(expense.id);
		const early = await fails(w.restore(w.alice, expense.id));
		expect([early.status, early.data.expense?.code]).toEqual([409, 'expired']);

		await runPurge();
		await until(async () => !(await exists(expense.id)), 'the purge');
		const late = await fails(w.restore(w.alice, expense.id));
		expect([late.status, late.data.expense?.code]).toEqual([409, 'expired']);
	});

	it('is a 404 for an expense that never existed', async () => {
		const w = await world();
		expect((await fails(w.restore(w.alice, 'abcdefghijklmno'))).status).toBe(404);
	});

	it('is refused while the group is scheduled for deletion', async () => {
		const w = await world();
		const expense = await w.create(w.alice);
		await w.remove(w.alice, expense.id);
		const admin = await adminClient();
		await admin.collection('groups').update(w.group.id, { delete_at: dateValue(Date.now() + DAY) });
		expect((await fails(w.restore(w.alice, expense.id))).status).toBe(423);
	});
});

describe('recurring expenses', () => {
	it('hands the template to the newest live occurrence and takes it back on restore', async () => {
		const w = await world();
		const first = await w.create(w.alice, {
			expenseDate: '2026-08-01',
			recurrence: { rule: 'MONTHLY' }
		});
		const admin = await adminClient();
		const seriesId = (await getExpense(first.id)).series;
		// A second occurrence, as the cron would make it.
		const second = await w.alice.pb.send<RecordModel>(expensesUrl(w.group.id), {
			method: 'POST',
			body: w.body({ expenseDate: '2026-09-01' })
		});
		await admin.collection('expenses').update(second.id, { series: seriesId });
		await admin.collection('recurring_series').update(seriesId, { last_expense: second.id });

		await w.remove(w.alice, second.id);
		let series = await admin.collection('recurring_series').getOne(seriesId);
		expect([series.last_expense, series.status]).toEqual([first.id, 'active']);

		await w.restore(w.alice, second.id);
		series = await admin.collection('recurring_series').getOne(seriesId);
		expect(series.last_expense).toBe(second.id);

		await w.remove(w.alice, second.id);
		await w.remove(w.alice, first.id);
		series = await admin.collection('recurring_series').getOne(seriesId);
		expect([series.last_expense, series.status]).toEqual(['', 'ended']);

		await w.restore(w.alice, first.id);
		series = await admin.collection('recurring_series').getOne(seriesId);
		expect([series.last_expense, series.status]).toEqual(['', 'ended']);
	});
});

describe('the purge job', () => {
	it('is registered', async () => {
		const admin = await adminClient();
		const crons = (await admin.send('/api/crons', { method: 'GET' })) as { id: string }[];
		expect(crons.map((cron) => cron.id)).toContain('purgeDeletedExpenses');
	});

	it('removes expenses past their date with their rows and documents, and keeps the rest', async () => {
		const w = await world();
		const form = new FormData();
		form.set('group', w.group.id);
		form.set('file', tinyPng(), 'a.png');
		const doc = await w.alice.pb.collection('expense_documents').create(form);
		const expired = await w.create(w.alice, { documents: [doc.id] });
		const waiting = await w.create(w.alice);
		const live = await w.create(w.alice);
		await w.remove(w.alice, expired.id);
		await w.remove(w.alice, waiting.id);
		await expireNow(expired.id);

		await runPurge();
		await until(async () => !(await exists(expired.id)), 'the purge');

		const admin = await adminClient();
		expect(await exists(waiting.id)).toBe(true);
		expect(await exists(live.id)).toBe(true);
		const rows = await admin.collection('expense_paid_for').getFullList({
			filter: admin.filter('expense = {:e}', { e: expired.id })
		});
		expect(rows).toEqual([]);
		expect(
			await admin
				.collection('expense_documents')
				.getOne(doc.id)
				.then(
					() => true,
					() => false
				)
		).toBe(false);
		const tombstones = await admin.collection('tombstones').getFullList({
			filter: admin.filter('record_id = {:e}', { e: expired.id })
		});
		expect(tombstones).toHaveLength(1);
	});

	it('leaves an expense restored in the meantime alone', async () => {
		const w = await world();
		const expense = await w.create(w.alice);
		await w.remove(w.alice, expense.id);
		await w.restore(w.alice, expense.id);
		// A stale purge date on a live row must not delete it.
		sql(`UPDATE expenses SET purge_at = ? WHERE id = ?`, dateValue(Date.now() - 1000), expense.id);
		await runPurge();
		const sentinel = await w.create(w.alice);
		await w.remove(w.alice, sentinel.id);
		await expireNow(sentinel.id);
		await runPurge();
		await until(async () => !(await exists(sentinel.id)), 'the purge');
		expect(await exists(expense.id)).toBe(true);
	});
});

describe('external ids', () => {
	it('report a soft-deleted expense as deleted, and recreating purges it first', async () => {
		const w = await world();
		const key = { externalId: 'row-9', externalSource: 'csv' };
		const { expense } = (await w.create(w.alice, key)) as unknown as { expense: RecordModel };
		await w.remove(w.alice, expense.id);

		const lookup = await fails(
			w.alice.pb.send(`${expensesUrl(w.group.id)}/by-external-id/row-9`, {
				query: { source: 'csv' }
			})
		);
		expect(lookup.status).toBe(410);
		expect(lookup.body).toMatchObject({ status: 'deleted', expenseId: expense.id });

		const skipped = await fails(w.create(w.alice, key));
		expect(skipped.status).toBe(410);

		const again = await w.alice.pb.send<{ status: string; expense: RecordModel }>(
			expensesUrl(w.group.id),
			{ method: 'POST', body: w.body({ ...key, recreateDeleted: true }) }
		);
		expect(again.status).toBe('created');
		expect(again.expense.id).not.toBe(expense.id);
		expect(await exists(expense.id)).toBe(false);
	});
});
