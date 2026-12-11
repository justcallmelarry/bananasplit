/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { newRecordId } from '#lib/records.js';
import { addGuest, createGroup, type TestUser } from './fixtures.js';
import { adminClient, createUser, pbUrl, restartPocketBase } from './harness.js';

const base = (groupId: string) => `/api/bananasplit/groups/${groupId}`;

type PaidForRow = RecordModel & { participant: string; shares: number; amount: number };
type Expense = RecordModel & { expand?: { expense_paid_for_via_expense?: PaidForRow[] } };
type Diff = { field: string; stored: unknown; submitted: unknown }[];
type Envelope = { status: string; expense: Expense; matches: boolean; diff?: Diff };
type BatchItem = {
	index: number;
	externalId: string;
	status: string;
	expenseId?: string;
	errors?: Record<string, string>;
	matches?: boolean;
	deletedAt?: string;
};
type BatchResult = {
	committed: boolean;
	items: BatchItem[];
	counts: Record<string, number>;
};

type Failure = { status: number; data: Record<string, { code: string }>; body: any };

async function fails(promise: Promise<unknown>): Promise<Failure> {
	try {
		await promise;
	} catch (err) {
		if (!(err instanceof ClientResponseError)) throw err;
		return { status: err.status, data: err.response.data ?? {}, body: err.response };
	}
	throw new Error('expected the request to fail');
}

const codes = (failure: Failure) =>
	Object.fromEntries(Object.entries(failure.data).map(([path, e]) => [path, e.code]));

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

const post = <T = Envelope>(user: TestUser, groupId: string, path: string, body: unknown) =>
	user.pb.send<T>(`${base(groupId)}${path}`, { method: 'POST', body });

const createKeyed = (user: TestUser, groupId: string, body: Record<string, unknown>) =>
	post(user, groupId, '/expenses', body);

const batch = (user: TestUser, groupId: string, body: Record<string, unknown>) =>
	post<BatchResult>(user, groupId, '/expenses/batch', body);

const lookup = (user: TestUser, groupId: string, id: string, source = '') =>
	user.pb.send<Expense>(`${base(groupId)}/expenses/by-external-id/${encodeURIComponent(id)}`, {
		query: source ? { source } : {}
	});

const remove = (user: TestUser, groupId: string, expenseId: string) =>
	user.pb.send(`${base(groupId)}/expenses/${expenseId}`, { method: 'DELETE' });

async function expensesWithKey(groupId: string, id: string, source = '') {
	const admin = await adminClient();
	return admin.collection('expenses').getFullList({
		filter: admin.filter('group = {:g} && external_id = {:i} && external_source = {:s}', {
			g: groupId,
			i: id,
			s: source
		})
	});
}

describe('create with an external id', () => {
	it('creates once, then answers exists with the same expense', async () => {
		const s = await setup();
		const first = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'tx-1', externalSource: 'bank' })
		);
		expect(first).toMatchObject({ status: 'created', matches: true });
		expect(first.expense).toMatchObject({ external_id: 'tx-1', external_source: 'bank', rev: 1 });
		const rows = first.expense.expand?.expense_paid_for_via_expense ?? [];
		expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(1000);

		const again = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'tx-1', externalSource: 'bank' })
		);
		expect(again).toMatchObject({ status: 'exists', matches: true });
		expect(again.expense.id).toBe(first.expense.id);
		expect(again.diff).toBeUndefined();
		expect(await expensesWithKey(s.group.id, 'tx-1', 'bank')).toHaveLength(1);
	});

	it('uses HTTP 201 for created and 200 otherwise', async () => {
		const s = await setup();
		const url = `${pbUrl()}${base(s.group.id)}/expenses`;
		const send = () =>
			fetch(url, {
				method: 'POST',
				headers: { 'content-type': 'application/json', authorization: s.alice.pb.authStore.token },
				body: JSON.stringify(s.body({ externalId: 'http-1' }))
			});
		expect((await send()).status).toBe(201);
		expect((await send()).status).toBe(200);
	});

	it('trims the key and keeps its case', async () => {
		const s = await setup();
		const first = await createKeyed(s.alice, s.group.id, s.body({ externalId: '  Tx-A ' }));
		expect(first.expense.external_id).toBe('Tx-A');
		const other = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'tx-a' }));
		expect(other.status).toBe('created');
		expect(other.expense.id).not.toBe(first.expense.id);
	});

	it('refuses control characters in the key', async () => {
		const s = await setup();
		const bad = await fails(createKeyed(s.alice, s.group.id, s.body({ externalId: 'a\nb' })));
		expect([bad.status, codes(bad)]).toEqual([400, { externalId: 'invalid' }]);
	});

	it('reports drift with the differing fields', async () => {
		const s = await setup();
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'tx-2' }));
		const drift = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'tx-2', amount: 1200, title: 'Dinner out', notes: 'x' })
		);
		expect(drift.status).toBe('exists');
		expect(drift.matches).toBe(false);
		expect(drift.diff?.map((d) => d.field).sort()).toEqual(['amount', 'notes', 'title']);
		expect(drift.diff?.find((d) => d.field === 'amount')).toEqual({
			field: 'amount',
			stored: 1000,
			submitted: 1200
		});
		expect(drift.expense.amount).toBe(1000);
	});

	it('sees a different split as drift', async () => {
		const s = await setup();
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'tx-3' }));
		const drift = await createKeyed(
			s.alice,
			s.group.id,
			s.body({
				externalId: 'tx-3',
				paidFor: [{ participant: s.pa.id, shares: 100 }],
				paidBy: s.pb.id
			})
		);
		expect(drift.diff?.map((d) => d.field).sort()).toEqual(['paidBy', 'paidFor']);
	});

	it('applies the payload in update mode and leaves a matching one alone', async () => {
		const s = await setup();
		const created = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'tx-4' }));
		const same = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'tx-4', onConflict: 'update' })
		);
		expect(same).toMatchObject({ status: 'exists', matches: true });
		expect(same.expense.rev).toBe(1);

		const changed = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'tx-4', onConflict: 'update', amount: 2500, title: 'Changed' })
		);
		expect(changed.status).toBe('updated');
		expect(changed.expense).toMatchObject({ id: created.expense.id, amount: 2500, rev: 2 });
		const rows = changed.expense.expand?.expense_paid_for_via_expense ?? [];
		expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(2500);
		const admin = await adminClient();
		const activities = await admin.collection('activities').getFullList({
			filter: admin.filter("expense = {:e} && activity_type = 'UPDATE_EXPENSE'", {
				e: created.expense.id
			})
		});
		expect(activities).toHaveLength(1);
	});

	it('is a 409 in error mode, with the stored expense', async () => {
		const s = await setup();
		const created = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'tx-5' }));
		const clash = await fails(
			createKeyed(s.alice, s.group.id, s.body({ externalId: 'tx-5', onConflict: 'error' }))
		);
		expect(clash.status).toBe(409);
		expect(codes(clash)).toEqual({ externalId: 'exists' });
		expect(clash.body.expense.id).toBe(created.expense.id);
		expect(clash.body.matches).toBe(true);

		const first = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'tx-6', onConflict: 'error' })
		);
		expect(first.status).toBe('created');
	});

	it('refuses an unknown onConflict', async () => {
		const s = await setup();
		const bad = await fails(
			createKeyed(s.alice, s.group.id, s.body({ externalId: 'x', onConflict: 'merge' }))
		);
		expect(codes(bad)).toEqual({ onConflict: 'invalid' });
	});

	it('creates exactly one expense for 20 concurrent identical requests', async () => {
		const s = await setup();
		const results = await Promise.all(
			Array.from({ length: 20 }, () =>
				createKeyed(s.alice, s.group.id, s.body({ externalId: 'race-1', externalSource: 'x' }))
			)
		);
		expect(results.filter((r) => r.status === 'created')).toHaveLength(1);
		expect(results.filter((r) => r.status === 'exists')).toHaveLength(19);
		expect(new Set(results.map((r) => r.expense.id)).size).toBe(1);
		expect(await expensesWithKey(s.group.id, 'race-1', 'x')).toHaveLength(1);
	});

	it('keeps sources and groups apart', async () => {
		const s = await setup();
		const a = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'same', externalSource: 'a' })
		);
		const b = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'same', externalSource: 'b' })
		);
		const none = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'same' }));
		expect([a.status, b.status, none.status]).toEqual(['created', 'created', 'created']);

		const { group: other, participantOf } = await createGroup(s.alice);
		const pa2 = participantOf[s.alice.user.id];
		const elsewhere = await createKeyed(s.alice, other.id, {
			...s.body({ externalId: 'same', externalSource: 'a' }),
			paidBy: pa2.id,
			paidFor: [{ participant: pa2.id, shares: 100 }]
		});
		expect(elsewhere.status).toBe('created');
		expect(elsewhere.expense.id).not.toBe(a.expense.id);
	});

	it('needs the id to refer to the same expense', async () => {
		const s = await setup();
		const id = newRecordId();
		const first = await createKeyed(s.alice, s.group.id, s.body({ id, externalId: 'tx-7' }));
		expect(first.expense.id).toBe(id);
		const same = await createKeyed(s.alice, s.group.id, s.body({ id, externalId: 'tx-7' }));
		expect([same.status, same.expense.id]).toEqual(['exists', id]);

		const mismatch = await fails(
			createKeyed(s.alice, s.group.id, s.body({ id: newRecordId(), externalId: 'tx-7' }))
		);
		expect([mismatch.status, codes(mismatch)]).toEqual([409, { id: 'mismatch' }]);

		const taken = await fails(
			createKeyed(s.alice, s.group.id, s.body({ id, externalId: 'tx-8', title: 'Different' }))
		);
		expect([taken.status, codes(taken)]).toEqual([409, { id: 'taken' }]);
	});

	it('logs CREATE_EXPENSE for a single create', async () => {
		const s = await setup();
		const { expense } = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'log-1' }));
		const admin = await adminClient();
		const logged = await admin.collection('activities').getFullList({
			filter: admin.filter('expense = {:e}', { e: expense.id })
		});
		expect(logged.map((a) => a.activity_type)).toEqual(['CREATE_EXPENSE']);
	});

	it('does not copy the key on to a recurring occurrence', async () => {
		const s = await setup();
		const { expense } = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'rec-1', recurrence: { rule: 'DAILY' }, expenseDate: '2026-01-01' })
		);
		expect(expense.series).not.toBe('');
		const admin = await adminClient();
		const all = await admin.collection('expenses').getFullList({
			filter: admin.filter('series = {:s}', { s: expense.series })
		});
		expect(all.filter((e) => e.external_id !== '')).toHaveLength(1);
	});
});

describe('lookup', () => {
	it('finds, misses, and remembers a deletion', async () => {
		const s = await setup();
		const { expense } = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'look/1', externalSource: 'bank' })
		);
		const found = await lookup(s.alice, s.group.id, 'look/1', 'bank');
		expect(found.id).toBe(expense.id);
		expect(found.expand?.expense_paid_for_via_expense).toHaveLength(3);

		expect((await fails(lookup(s.alice, s.group.id, 'look/1'))).status).toBe(404);
		expect((await fails(lookup(s.alice, s.group.id, 'missing', 'bank'))).status).toBe(404);

		await remove(s.alice, s.group.id, expense.id);
		const gone = await fails(lookup(s.alice, s.group.id, 'look/1', 'bank'));
		expect(gone.status).toBe(410);
		expect(gone.body).toMatchObject({ status: 'deleted', expenseId: expense.id });
		expect(typeof gone.body.deletedAt).toBe('string');
	});

	it('is a 404 for outsiders and a 400 for an unusable key', async () => {
		const s = await setup();
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'priv' }));
		const outsider = await createUser();
		expect((await fails(lookup(outsider, s.group.id, 'priv'))).status).toBe(404);
		expect((await fails(lookup(s.alice, s.group.id, 'x'.repeat(129)))).status).toBe(400);
	});

	it('answers a bulk lookup per item', async () => {
		const s = await setup();
		const kept = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'a' }));
		const doomed = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'b' }));
		await remove(s.alice, s.group.id, doomed.expense.id);
		const result = await post<{ items: Record<string, unknown>[] }>(
			s.alice,
			s.group.id,
			'/expenses/lookup',
			{
				items: [
					{ externalId: 'a' },
					{ externalId: 'b' },
					{ externalId: 'c' },
					{ source: 'other', externalId: 'a' }
				]
			}
		);
		expect(result.items.map((i) => i.status)).toEqual(['exists', 'deleted', 'unknown', 'unknown']);
		expect(result.items[0]).toMatchObject({ expenseId: kept.expense.id, rev: 1 });
		expect(result.items[1]).toMatchObject({ expenseId: doomed.expense.id });
		expect(typeof result.items[1].deletedAt).toBe('string');
	});

	it('limits a bulk lookup to 1000 items and checks each one', async () => {
		const s = await setup();
		const tooMany = await fails(
			post(s.alice, s.group.id, '/expenses/lookup', {
				items: Array.from({ length: 1001 }, (_, i) => ({ externalId: `k${i}` }))
			})
		);
		expect(codes(tooMany)).toEqual({ items: 'tooMany' });
		const bad = await fails(
			post(s.alice, s.group.id, '/expenses/lookup', { items: [{ externalId: 'ok' }, {}] })
		);
		expect(codes(bad)).toEqual({ 'items.1.externalId': 'required' });
		const none = await fails(post(s.alice, s.group.id, '/expenses/lookup', { items: [] }));
		expect(codes(none)).toEqual({ items: 'invalid' });
	});

	it('filters the change feed by external key', async () => {
		const s = await setup();
		const a = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'f1', externalSource: 'bank' })
		);
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'f2', externalSource: 'bank' }));
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'f1', externalSource: 'other' }));
		await createKeyed(s.alice, s.group.id, s.body());

		const feed = (query: Record<string, string>) =>
			s.alice.pb.send<{ expenses: Expense[]; participants: unknown[]; deleted: { id: string }[] }>(
				`${base(s.group.id)}/changes`,
				{ query }
			);
		const one = await feed({ externalId: 'f1', source: 'bank' });
		expect(one.expenses.map((e) => e.id)).toEqual([a.expense.id]);
		expect(one.participants).toEqual([]);
		expect((await feed({ source: 'bank' })).expenses).toHaveLength(2);

		await remove(s.alice, s.group.id, a.expense.id);
		const after = await feed({ externalId: 'f1', source: 'bank' });
		expect(after.expenses).toEqual([]);
		expect(after.deleted.map((d) => d.id)).toEqual([a.expense.id]);
	});

	it('is also reachable through the collection list filter', async () => {
		const s = await setup();
		const a = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'list-1' }));
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'list-2' }));
		const list = await s.alice.pb.collection('expenses').getFullList({
			filter: s.alice.pb.filter('group = {:g} && external_id = {:i}', {
				g: s.group.id,
				i: 'list-1'
			})
		});
		expect(list.map((e) => e.id)).toEqual([a.expense.id]);
	});
});

describe('deleted expenses are remembered', () => {
	it('does not resurrect one, unless asked to', async () => {
		const s = await setup();
		const created = await createKeyed(s.alice, s.group.id, s.body({ externalId: 'del-1' }));
		await remove(s.alice, s.group.id, created.expense.id);

		const blocked = await fails(createKeyed(s.alice, s.group.id, s.body({ externalId: 'del-1' })));
		expect(blocked.status).toBe(410);
		expect(blocked.body).toMatchObject({ status: 'deleted', expenseId: created.expense.id });
		expect(await expensesWithKey(s.group.id, 'del-1')).toHaveLength(0);

		const again = await createKeyed(
			s.alice,
			s.group.id,
			s.body({ externalId: 'del-1', recreateDeleted: true })
		);
		expect(again.status).toBe('created');
		expect(again.expense.id).not.toBe(created.expense.id);
		expect((await lookup(s.alice, s.group.id, 'del-1')).id).toBe(again.expense.id);
	});
});

describe('batch', () => {
	const items = (s: Awaited<ReturnType<typeof setup>>, n: number, extra = {}) =>
		Array.from({ length: n }, (_, i) =>
			s.body({
				externalId: `row-${i}`,
				externalSource: 'csv',
				title: `Row ${i}`,
				amount: 100 + i,
				...extra
			})
		);

	it('creates 500 items, then re-running reports 500 exists', async () => {
		const s = await setup();
		const body = { expenses: items(s, 500) };
		const first = await batch(s.alice, s.group.id, body);
		expect(first.committed).toBe(true);
		expect(first.counts).toMatchObject({ created: 500, exists: 0, invalid: 0 });
		expect(first.items[0]).toMatchObject({ index: 0, externalId: 'row-0', status: 'created' });
		expect(first.items.map((i) => i.index)).toEqual(Array.from({ length: 500 }, (_, i) => i));

		const second = await batch(s.alice, s.group.id, body);
		expect(second.counts).toMatchObject({ created: 0, exists: 500 });
		expect(second.items.every((i) => i.status === 'exists' && i.matches === true)).toBe(true);

		const admin = await adminClient();
		const stored = await admin.collection('expenses').getFullList({
			filter: admin.filter('group = {:g}', { g: s.group.id }),
			expand: 'expense_paid_for_via_expense',
			batch: 500
		});
		expect(stored).toHaveLength(500);
		for (const expense of stored) {
			const rows = (expense.expand?.expense_paid_for_via_expense ?? []) as PaidForRow[];
			expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(expense.amount);
		}

		const activities = await admin.collection('activities').getFullList({
			filter: admin.filter('group = {:g}', { g: s.group.id })
		});
		expect(activities.map((a) => a.activity_type)).toEqual(['EXPENSES_BATCH_CREATED']);
		expect(JSON.parse(activities[0].data)).toEqual({
			source: 'csv',
			created: 500,
			exists: 0,
			updated: 0,
			failed: 0
		});
	}, 120_000);

	it('keeps valid items when others are invalid, and says why', async () => {
		const s = await setup();
		const good = items(s, 3);
		const result = await batch(s.alice, s.group.id, {
			expenses: [
				good[0],
				{ ...good[1], amount: 'lots' },
				s.body({ title: 'no key' }),
				{ ...good[2], externalId: 'row-0' },
				{ ...good[2], externalId: 'row-ref', paidBy: 'nobody' },
				good[2]
			]
		});
		expect(result.committed).toBe(true);
		expect(result.items.map((i) => i.status)).toEqual([
			'created',
			'invalid',
			'invalid',
			'invalid',
			'invalid',
			'created'
		]);
		expect(result.items[1].errors).toEqual({ amount: 'invalid' });
		expect(result.items[2].errors).toEqual({ externalId: 'required' });
		expect(result.items[3].errors).toEqual({ externalId: 'duplicateExternalId' });
		expect(result.items[4].errors).toMatchObject({ paidBy: 'invalid' });
		expect(result.counts).toMatchObject({ created: 2, invalid: 4 });

		const rerun = await batch(s.alice, s.group.id, { expenses: [good[0], good[2]] });
		expect(rerun.items.map((i) => i.status)).toEqual(['exists', 'exists']);
	});

	it('honours onConflict for existing items', async () => {
		const s = await setup();
		await batch(s.alice, s.group.id, { expenses: items(s, 2) });
		const changed = items(s, 2).map((e) => ({ ...e, amount: 9999 }));

		const skip = await batch(s.alice, s.group.id, { expenses: changed });
		expect(skip.items.map((i) => [i.status, i.matches])).toEqual([
			['exists', false],
			['exists', false]
		]);
		const error = await batch(s.alice, s.group.id, { onConflict: 'error', expenses: changed });
		expect(error.items.map((i) => [i.status, i.errors])).toEqual([
			['error', { externalId: 'exists' }],
			['error', { externalId: 'exists' }]
		]);
		const update = await batch(s.alice, s.group.id, { onConflict: 'update', expenses: changed });
		expect(update.counts).toMatchObject({ updated: 2 });
		expect((await lookup(s.alice, s.group.id, 'row-0', 'csv')).amount).toBe(9999);
	});

	it('reports a deleted key and recreates it on request', async () => {
		const s = await setup();
		const first = await batch(s.alice, s.group.id, { expenses: items(s, 2) });
		await remove(s.alice, s.group.id, first.items[0].expenseId!);

		const rerun = await batch(s.alice, s.group.id, { expenses: items(s, 2) });
		expect(rerun.items.map((i) => i.status)).toEqual(['deleted', 'exists']);
		expect(typeof rerun.items[0].deletedAt).toBe('string');

		const forced = await batch(s.alice, s.group.id, {
			recreateDeleted: true,
			expenses: items(s, 2)
		});
		expect(forced.items.map((i) => i.status)).toEqual(['created', 'exists']);
	});

	it('writes nothing in an atomic batch with an invalid item', async () => {
		const s = await setup();
		const failure = await fails(
			batch(s.alice, s.group.id, {
				atomic: true,
				expenses: [...items(s, 3), { ...items(s, 1)[0], externalId: 'bad', amount: 0 }]
			})
		);
		expect(failure.status).toBe(400);
		const body = failure.body as BatchResult;
		expect(body.committed).toBe(false);
		expect(body.items.map((i) => i.status)).toEqual([
			'rolledBack',
			'rolledBack',
			'rolledBack',
			'invalid'
		]);
		expect(body.items[3].errors).toEqual({ amount: 'amountNotZero' });

		const admin = await adminClient();
		expect(
			await admin.collection('expenses').getFullList({
				filter: admin.filter('group = {:g}', { g: s.group.id })
			})
		).toHaveLength(0);
		expect(
			await admin.collection('activities').getFullList({
				filter: admin.filter('group = {:g}', { g: s.group.id })
			})
		).toHaveLength(0);
	});

	it('commits an atomic batch that is fine, and re-running it is a no-op', async () => {
		const s = await setup();
		const body = { atomic: true, expenses: items(s, 5) };
		expect((await batch(s.alice, s.group.id, body)).counts).toMatchObject({ created: 5 });
		const again = await batch(s.alice, s.group.id, body);
		expect(again.committed).toBe(true);
		expect(again.counts).toMatchObject({ exists: 5 });
		const admin = await adminClient();
		const activities = await admin.collection('activities').getFullList({
			filter: admin.filter('group = {:g}', { g: s.group.id })
		});
		expect(activities).toHaveLength(1);
	});

	it('refuses an empty batch, a non-array and a flag of the wrong type', async () => {
		const s = await setup();
		for (const [body, expected] of [
			[{ expenses: [] }, { expenses: 'invalid' }],
			[{ expenses: 'x' }, { expenses: 'invalid' }],
			[{ expenses: items(s, 1), atomic: 'yes' }, { atomic: 'invalid' }],
			[{ expenses: items(s, 1), onConflict: 'merge' }, { onConflict: 'invalid' }]
		] as const) {
			const failure = await fails(batch(s.alice, s.group.id, body as never));
			expect([failure.status, codes(failure)]).toEqual([400, expected]);
		}
	});

	it('is for verified members only', async () => {
		const s = await setup();
		const outsider = await createUser();
		expect((await fails(batch(outsider, s.group.id, { expenses: items(s, 1) }))).status).toBe(404);
	});
});

describe('limits', () => {
	it('caps the batch size and rate from the environment', async () => {
		await restartPocketBase({ MAX_BATCH_ITEMS: '3', BATCH_RATE_LIMIT: '2' });
		const s = await setup();
		const make = (n: number) =>
			Array.from({ length: n }, (_, i) => s.body({ externalId: `lim-${i}` }));
		const tooMany = await fails(batch(s.alice, s.group.id, { expenses: make(4) }));
		expect(codes(tooMany)).toEqual({ expenses: 'tooMany' });
		expect((await batch(s.alice, s.group.id, { expenses: make(3) })).counts.created).toBe(3);
		const limited = await fails(batch(s.alice, s.group.id, { expenses: make(1) }));
		expect(limited.status).toBe(429);
		await restartPocketBase();
	});
});

describe('authentication for integrations', () => {
	it('accepts the token as the raw header and with a Bearer prefix', async () => {
		const s = await setup();
		await createKeyed(s.alice, s.group.id, s.body({ externalId: 'auth-1' }));
		const token = s.alice.pb.authStore.token;
		const url = `${pbUrl()}${base(s.group.id)}/expenses/by-external-id/auth-1`;
		expect((await fetch(url, { headers: { authorization: token } })).status).toBe(200);
		expect((await fetch(url, { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
		expect((await fetch(url)).status).toBe(401);
	});
});
