/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { newRecordId } from '#lib/records.js';
import { computeOwed } from '#lib/splits/index.js';
import type { SplitMode } from '#lib/types.js';
import { addGuest, createExpense, createGroup, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, client, createUser, restartPocketBase } from './harness.js';

const collectionUrl = (groupId: string) => `/api/bananasplit/groups/${groupId}/expenses`;
const expenseUrl = (groupId: string, expenseId: string) => `${collectionUrl(groupId)}/${expenseId}`;

type Failure = { status: number; data: Record<string, { code: string }> };

async function fails(promise: Promise<unknown>): Promise<Failure> {
	try {
		await promise;
	} catch (err) {
		if (!(err instanceof ClientResponseError)) throw err;
		return { status: err.status, data: err.response.data ?? {} };
	}
	throw new Error('expected the request to fail');
}

const codes = (failure: Failure) =>
	Object.fromEntries(Object.entries(failure.data).map(([path, e]) => [path, e.code]));

type PaidForRow = RecordModel & { participant: string; shares: number; amount: number };
type ExpenseResponse = RecordModel & {
	expand: {
		expense_paid_for_via_expense: PaidForRow[];
		expense_documents_via_expense?: RecordModel[];
	};
};

const documentsOf = (expense: ExpenseResponse) =>
	(expense.expand.expense_documents_via_expense ?? []).map((d) => d.id).sort();

function create(user: TestUser, groupId: string, body: Record<string, unknown>) {
	return user.pb.send<ExpenseResponse>(collectionUrl(groupId), { method: 'POST', body });
}

function update(user: TestUser, groupId: string, id: string, body: Record<string, unknown>) {
	return user.pb.send<ExpenseResponse>(expenseUrl(groupId, id), { method: 'PUT', body });
}

function remove(user: TestUser, groupId: string, id: string) {
	return user.pb.send(expenseUrl(groupId, id), { method: 'DELETE' });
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

async function uploadDocument(user: TestUser, groupId: string): Promise<RecordModel> {
	const form = new FormData();
	form.append('group', groupId);
	form.append('file', tinyPng(), 'receipt.png');
	form.append('width', '1');
	form.append('height', '1');
	return user.pb.collection('expense_documents').create(form);
}

async function rowsOf(expenseId: string): Promise<PaidForRow[]> {
	const admin = await adminClient();
	return admin.collection('expense_paid_for').getFullList<PaidForRow>({
		filter: admin.filter('expense = {:e}', { e: expenseId }),
		sort: 'participant'
	});
}

async function activitiesOf(groupId: string): Promise<RecordModel[]> {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: admin.filter('group = {:g}', { g: groupId }),
		sort: 'time,id'
	});
}

const owedOf = (rows: { participant: string; amount: number }[]) =>
	Object.fromEntries(rows.map((r) => [r.participant, r.amount]));

describe('POST /api/bananasplit/groups/{groupId}/expenses', () => {
	it('creates the expense with stored owed amounts and logs it', async () => {
		const s = await setup();
		const expense = await create(s.bob, s.group.id, s.body({ notes: 'Tapas' }));

		expect(expense).toMatchObject({
			group: s.group.id,
			expense_date: '2026-09-01',
			title: 'Dinner',
			amount: 1000,
			paid_by: s.pa.id,
			split_mode: 'EVENLY',
			is_reimbursement: false,
			notes: 'Tapas',
			recurrence_rule: 'NONE',
			created_by: s.bob.user.id,
			rev: 1,
			external_id: '',
			external_source: ''
		});
		const admin = await adminClient();
		const uncategorized = await admin
			.collection('categories')
			.getFirstListItem(admin.filter('key = {:k}', { k: 'uncategorized.general' }));
		expect(expense.category).toBe(uncategorized.id);

		const rows = expense.expand.expense_paid_for_via_expense;
		const expected = computeOwed({
			seed: expense.id,
			amount: 1000,
			splitMode: 'EVENLY',
			paidFor: [s.pa, s.pb, s.carol].map((p) => ({ participant: p.id, shares: 100 }))
		});
		expect(owedOf(rows)).toEqual(Object.fromEntries(expected));
		expect(rows.map((r) => r.amount).sort()).toEqual([333, 333, 334]);
		expect(owedOf(await rowsOf(expense.id))).toEqual(owedOf(rows));

		const [activity] = await activitiesOf(s.group.id);
		expect(activity).toMatchObject({
			activity_type: 'CREATE_EXPENSE',
			user: s.bob.user.id,
			participant: s.pb.id,
			expense: expense.id,
			data: 'Dinner'
		});

		// Both members read it through the normal rules.
		expect((await s.alice.pb.collection('expenses').getOne(expense.id)).id).toBe(expense.id);
	});

	it('ignores client-supplied owed amounts, created_by, rev and series', async () => {
		const s = await setup();
		const expense = await create(
			s.alice,
			s.group.id,
			s.body({
				paidFor: [
					{ participant: s.pa.id, shares: 100, amount: 1000 },
					{ participant: s.pb.id, shares: 100, amount: 0 }
				],
				created_by: s.bob.user.id,
				createdBy: s.bob.user.id,
				rev: 7,
				series: 'x'
			})
		);
		expect(expense).toMatchObject({ created_by: s.alice.user.id, rev: 1, series: '' });
		expect(expense.expand.expense_paid_for_via_expense.map((r) => r.amount)).toEqual([500, 500]);
	});

	it('stores the original amount, currency, rate, category, reimbursement and recurrence', async () => {
		const s = await setup();
		const admin = await adminClient();
		const category = await admin
			.collection('categories')
			.getFirstListItem(admin.filter('key = {:k}', { k: 'food-and-drink.dining-out' }));
		const expense = await create(
			s.alice,
			s.group.id,
			s.body({
				amount: -1200,
				originalAmount: -1000,
				originalCurrency: 'USD',
				conversionRate: 1.2,
				category: category.id,
				isReimbursement: true,
				recurrence: { rule: 'MONTHLY' },
				paidFor: [{ participant: s.pb.id, shares: 100 }]
			})
		);
		expect(expense).toMatchObject({
			amount: -1200,
			original_amount: -1000,
			original_currency: 'USD',
			conversion_rate: 1.2,
			category: category.id,
			is_reimbursement: true,
			recurrence_rule: 'MONTHLY'
		});
		expect(expense.expand.expense_paid_for_via_expense.map((r) => r.amount)).toEqual([-1200]);
	});

	it('attaches uploaded documents', async () => {
		const s = await setup();
		const d1 = await uploadDocument(s.alice, s.group.id);
		const d2 = await uploadDocument(s.bob, s.group.id);
		const expense = await create(s.alice, s.group.id, s.body({ documents: [d1.id, d2.id] }));
		expect(documentsOf(expense)).toEqual([d1.id, d2.id].sort());
		const admin = await adminClient();
		for (const doc of [d1, d2]) {
			expect((await admin.collection('expense_documents').getOne(doc.id)).expense).toBe(expense.id);
		}
		// Attached documents are no longer deletable by members.
		expect((await fails(s.alice.pb.collection('expense_documents').delete(d1.id))).status).toBe(
			404
		);
	});
});

describe('owed amounts', () => {
	const MODES: SplitMode[] = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'];

	/** A small deterministic generator, so a failure reproduces. */
	function rng(seed: number) {
		let x = seed;
		return (max: number) => {
			x = (x * 1103515245 + 12345) % 2 ** 31;
			return x % max;
		};
	}

	function sharesFor(mode: SplitMode, n: number, amount: number, next: (max: number) => number) {
		if (mode === 'EVENLY') return Array(n).fill(100);
		if (mode === 'BY_SHARES') return Array.from({ length: n }, () => 50 + next(400));
		const total = mode === 'BY_PERCENTAGE' ? 10_000 : Math.abs(amount);
		// n positive parts summing to total: each gets 1, the rest is spread randomly.
		const parts = Array(n).fill(1);
		for (let rest = total - n; rest > 0;) {
			const chunk = Math.min(rest, 1 + next(Math.max(1, Math.floor(total / n))));
			parts[next(n)] += chunk;
			rest -= chunk;
		}
		return parts;
	}

	it('equal the engine and sum to the amount for every mode and 2..20 participants', async () => {
		const alice = await createUser();
		const { group, participantOf } = await createGroup(alice);
		const guests = [];
		for (let i = 0; i < 19; i++) guests.push(await addGuest(group, `Guest ${i}`));
		const people = [participantOf[alice.user.id], ...guests];
		const next = rng(42);

		for (const mode of MODES) {
			for (let n = 2; n <= 20; n++) {
				const sign = n % 3 === 0 ? -1 : 1;
				const amount = sign * (n + next(100_000));
				const shares = sharesFor(mode, n, amount, next);
				const paidFor = people
					.slice(0, n)
					.map((p, i) => ({ participant: p.id, shares: shares[i] }));
				const expense = await create(alice, group.id, {
					title: `${mode} ${n}`,
					amount,
					paidBy: people[0].id,
					paidFor,
					splitMode: mode
				});
				const stored = await rowsOf(expense.id);
				const expected = computeOwed({ seed: expense.id, amount, splitMode: mode, paidFor });
				expect(owedOf(stored), `${mode} n=${n}`).toEqual(Object.fromEntries(expected));
				expect(
					stored.reduce((sum, r) => sum + r.amount, 0),
					`${mode} n=${n}`
				).toBe(amount);
				expect(stored.map((r) => r.shares).sort(), `${mode} n=${n}`).toEqual(
					paidFor.map((p) => p.shares).sort()
				);
			}
		}
	}, 120_000);

	it('handles the amount and weight bounds without a 500', async () => {
		const s = await setup();
		const two = (a: number, b: number) => [
			{ participant: s.pa.id, shares: a },
			{ participant: s.pb.id, shares: b }
		];
		const max = await create(
			s.alice,
			s.group.id,
			s.body({ amount: 1_000_000_000, splitMode: 'BY_SHARES', paidFor: two(4_500_000, 4_499_999) })
		);
		expect(max.expand.expense_paid_for_via_expense.reduce((t, r) => t + r.amount, 0)).toBe(
			1_000_000_000
		);
		for (const body of [
			s.body({ amount: 1_000_000_001 }),
			s.body({ amount: 2 ** 53 }),
			s.body({ splitMode: 'BY_SHARES', paidFor: two(4_500_000, 4_500_001) }),
			s.body({ splitMode: 'BY_SHARES', paidFor: two(2 ** 53, 1) }),
			s.body({ splitMode: 'BY_AMOUNT', paidFor: two(2 ** 53 - 1, 1) })
		]) {
			expect((await fails(create(s.alice, s.group.id, body))).status).toBe(400);
		}
	});
});

describe('client-chosen ids', () => {
	it('uses the id, so the owed amounts equal what the client computed from it', async () => {
		const alice = await createUser();
		const { group, participantOf } = await createGroup(alice);
		const guests = [];
		for (let i = 0; i < 19; i++) guests.push(await addGuest(group, `Guest ${i}`));
		const people = [participantOf[alice.user.id], ...guests];

		for (let n = 2; n <= 20; n++) {
			// 10 cents over n people never divides evenly, so the tie-break decides who pays the extra
			const amount = n * 100 + 7;
			const id = newRecordId();
			const paidFor = people.slice(0, n).map((p) => ({ participant: p.id, shares: 100 }));
			const expected = computeOwed({ seed: id, amount, splitMode: 'EVENLY', paidFor });

			const expense = await create(alice, group.id, {
				id,
				title: `Even ${n}`,
				amount,
				paidBy: people[0].id,
				paidFor,
				splitMode: 'EVENLY'
			});

			expect(expense.id, `n=${n}`).toBe(id);
			expect(owedOf(await rowsOf(id)), `n=${n}`).toEqual(Object.fromEntries(expected));
		}
	}, 60_000);

	it('rejects a malformed id and one that is taken', async () => {
		const s = await setup();
		for (const id of ['short', 'UPPERCASE1234567', 'has space 123456', 12345, 'abcdefghijklmnop']) {
			expect(codes(await fails(create(s.alice, s.group.id, s.body({ id })))), String(id)).toEqual({
				id: 'invalid'
			});
		}

		const id = newRecordId();
		await create(s.alice, s.group.id, s.body({ id }));
		const again = await fails(create(s.alice, s.group.id, s.body({ id, title: 'Again' })));
		expect(again.status).toBe(409);
		expect(codes(again)).toEqual({ id: 'taken' });
	});

	it('still mints an id when none is sent', async () => {
		const s = await setup();
		const expense = await create(s.alice, s.group.id, s.body());
		expect(expense.id).toMatch(/^[a-z0-9]{15}$/);
	});
});

/** The group's currency is EUR, so USD is another one. */
const ABROAD = { originalAmount: 1000, originalCurrency: 'USD', conversionRate: 1.2 };

describe('validation', () => {
	it.each([
		[{ title: 'x' }, { title: 'min2' }],
		[{ title: undefined }, { title: 'titleRequired' }],
		[{ title: 'x'.repeat(201) }, { title: 'max200' }],
		[{ amount: 0 }, { amount: 'amountNotZero' }],
		[{ amount: 1_000_000_001 }, { amount: 'amountTenMillion' }],
		[{ amount: 12.5 }, { amount: 'invalidNumber' }],
		[{ amount: '10.00' }, { amount: 'invalid' }],
		[{ ...ABROAD, conversionRate: 0 }, { conversionRate: 'ratePositive' }],
		[{ ...ABROAD, originalAmount: 0 }, { originalAmount: 'amountNotZero' }],
		[{ ...ABROAD, originalCurrency: 'usd' }, { originalCurrency: 'currencyCode' }],
		[{ ...ABROAD, originalCurrency: 'EUR' }, { originalCurrency: 'sameCurrency' }],
		[
			{ originalAmount: 1000 },
			{ originalCurrency: 'originalCurrencyRequired', conversionRate: 'conversionRateRequired' }
		],
		[
			{ originalCurrency: 'USD' },
			{ originalAmount: 'originalAmountRequired', conversionRate: 'conversionRateRequired' }
		],
		[
			{ conversionRate: 1.2 },
			{ originalAmount: 'originalAmountRequired', originalCurrency: 'originalCurrencyRequired' }
		],
		[{ expenseDate: '1.9.2026' }, { expenseDate: 'invalidDate' }],
		[{ expenseDate: '2026-02-31' }, { expenseDate: 'invalidDate' }],
		[{ paidBy: '' }, { paidBy: 'paidByRequired' }],
		[{ paidFor: [] }, { paidFor: 'paidForMin1' }],
		[{ notes: 'x'.repeat(5001) }, { notes: 'max5000' }],
		[{ splitMode: 'HALVES' }, { splitMode: 'invalid' }],
		[{ recurrence: { rule: 'HOURLY' } }, { 'recurrence.rule': 'invalid' }]
	])('%j -> %j', async (overrides, expected) => {
		const s = await setup();
		const failure = await fails(create(s.alice, s.group.id, s.body(overrides)));
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual(expected);
	});

	it('checks shares per split mode', async () => {
		const s = await setup();
		const rows = (...shares: number[]) =>
			[s.pa, s.pb, s.carol].slice(0, shares.length).map((p, i) => ({
				participant: p.id,
				shares: shares[i]
			}));
		const cases: [Record<string, unknown>, Record<string, string>][] = [
			[{ paidFor: rows(100, 0) }, { paidFor: 'noZeroShares' }],
			[{ splitMode: 'BY_SHARES', paidFor: rows(100, -1) }, { paidFor: 'noZeroShares' }],
			[
				{ splitMode: 'BY_SHARES', paidFor: rows(150, 1.5) },
				{ 'paidFor.1.shares': 'invalidNumber' }
			],
			[{ splitMode: 'BY_AMOUNT', paidFor: rows(500, 499) }, { paidFor: 'amountSum' }],
			[{ splitMode: 'BY_PERCENTAGE', paidFor: rows(5000, 4999) }, { paidFor: 'percentageSum' }],
			[
				{ paidFor: [...rows(100, 100), { participant: s.pa.id, shares: 100 }] },
				{ 'paidFor.2.participant': 'duplicateParticipant' }
			]
		];
		for (const [overrides, expected] of cases) {
			const failure = await fails(create(s.alice, s.group.id, s.body(overrides)));
			expect(failure.status, JSON.stringify(overrides)).toBe(400);
			expect(codes(failure), JSON.stringify(overrides)).toEqual(expected);
		}
	});

	it('rejects participants, categories and documents from elsewhere', async () => {
		const s = await setup();
		const other = await createGroup(s.alice);
		const outsider = other.participantOf[s.alice.user.id];
		const foreignDoc = await uploadDocument(s.alice, other.group.id);
		const attached = await uploadDocument(s.alice, s.group.id);
		const owner = await create(s.alice, s.group.id, s.body({ documents: [attached.id] }));

		const cases: [Record<string, unknown>, Record<string, string>][] = [
			[{ paidBy: outsider.id }, { paidBy: 'invalid' }],
			[
				{
					paidFor: [
						{ participant: s.pa.id, shares: 100 },
						{ participant: outsider.id, shares: 100 }
					]
				},
				{ 'paidFor.1.participant': 'invalid' }
			],
			[{ paidBy: 'nosuchparticip' }, { paidBy: 'invalid' }],
			[{ category: 'nosuchcategory' }, { category: 'invalid' }],
			[{ documents: [foreignDoc.id] }, { 'documents.0': 'invalid' }],
			[{ documents: ['nosuchdocument'] }, { 'documents.0': 'invalid' }],
			[{ documents: [attached.id] }, { 'documents.0': 'invalid' }]
		];
		for (const [overrides, expected] of cases) {
			const failure = await fails(create(s.alice, s.group.id, s.body(overrides)));
			expect(failure.status, JSON.stringify(overrides)).toBe(400);
			expect(codes(failure), JSON.stringify(overrides)).toEqual(expected);
		}
		// Nothing but the one valid expense was written.
		const admin = await adminClient();
		const all = await admin
			.collection('expenses')
			.getFullList({ filter: admin.filter('group = {:g}', { g: s.group.id }) });
		expect(all.map((e) => e.id)).toEqual([owner.id]);
	});
});

describe('access', () => {
	it('gives non-members, unknown groups and foreign expenses a 404', async () => {
		const s = await setup();
		const mallory = await createUser();
		const own = await createGroup(mallory);
		const expense = await create(s.alice, s.group.id, s.body());

		expect((await fails(create(mallory, s.group.id, s.body()))).status).toBe(404);
		expect((await fails(create(mallory, s.group.id, { title: 1 }))).status).toBe(404);
		expect((await fails(update(mallory, s.group.id, expense.id, s.body()))).status).toBe(404);
		expect((await fails(remove(mallory, s.group.id, expense.id))).status).toBe(404);
		expect((await fails(create(s.alice, 'nosuchgroup0000', s.body()))).status).toBe(404);
		// Mallory's own group in the path does not reach Alice's expense.
		expect((await fails(remove(mallory, own.group.id, expense.id))).status).toBe(404);
		expect((await fails(update(s.alice, s.group.id, 'nosuchexpense00', s.body()))).status).toBe(
			404
		);
		expect((await rowsOf(expense.id)).length).toBe(3);
	});

	it('rejects unverified (403) and anonymous (401) callers', async () => {
		const s = await setup();
		const unverified = await createUser(undefined, { verified: false });
		const admin = await adminClient();
		await admin.collection('groups').update(s.group.id, { 'members+': unverified.user.id });
		const expense = await create(s.alice, s.group.id, s.body());

		expect((await fails(create(unverified, s.group.id, s.body()))).status).toBe(403);
		expect((await fails(update(unverified, s.group.id, expense.id, s.body()))).status).toBe(403);
		expect((await fails(remove(unverified, s.group.id, expense.id))).status).toBe(403);

		const anonymous = client();
		for (const [url, method] of [
			[collectionUrl(s.group.id), 'POST'],
			[expenseUrl(s.group.id, expense.id), 'PUT'],
			[expenseUrl(s.group.id, expense.id), 'DELETE']
		]) {
			expect((await fails(anonymous.send(url, { method, body: s.body() }))).status).toBe(401);
		}
	});
});

describe('PUT /api/bananasplit/groups/{groupId}/expenses/{expenseId}', () => {
	it('replaces the split, recomputes owed amounts, bumps rev and keeps created_by', async () => {
		const s = await setup();
		const created = await create(s.alice, s.group.id, s.body());
		const oldRows = await rowsOf(created.id);

		const paidFor = [
			{ participant: s.pb.id, shares: 3000 },
			{ participant: s.carol.id, shares: 7000 }
		];
		const updated = await update(
			s.bob,
			s.group.id,
			created.id,
			s.body({ title: 'Late dinner', amount: 999, splitMode: 'BY_PERCENTAGE', paidFor })
		);
		expect(updated).toMatchObject({
			id: created.id,
			title: 'Late dinner',
			amount: 999,
			split_mode: 'BY_PERCENTAGE',
			created_by: s.alice.user.id,
			rev: 2
		});
		const rows = await rowsOf(created.id);
		expect(owedOf(rows)).toEqual(
			Object.fromEntries(
				computeOwed({ seed: created.id, amount: 999, splitMode: 'BY_PERCENTAGE', paidFor })
			)
		);
		expect(owedOf(updated.expand.expense_paid_for_via_expense)).toEqual(owedOf(rows));
		expect(rows.some((r) => oldRows.some((o) => o.id === r.id))).toBe(false);

		const activities = await activitiesOf(s.group.id);
		expect(activities.at(-1)).toMatchObject({
			activity_type: 'UPDATE_EXPENSE',
			user: s.bob.user.id,
			participant: s.pb.id,
			expense: created.id,
			data: 'Late dinner'
		});
		expect((await update(s.alice, s.group.id, created.id, s.body())).rev).toBe(3);
	});

	it('keeps, attaches and deletes documents', async () => {
		const s = await setup();
		const keep = await uploadDocument(s.alice, s.group.id);
		const drop = await uploadDocument(s.alice, s.group.id);
		const add = await uploadDocument(s.bob, s.group.id);
		const expense = await create(s.alice, s.group.id, s.body({ documents: [keep.id, drop.id] }));

		const updated = await update(
			s.alice,
			s.group.id,
			expense.id,
			s.body({ documents: [keep.id, add.id] })
		);
		expect(documentsOf(updated)).toEqual([keep.id, add.id].sort());
		const admin = await adminClient();
		const docs = await admin
			.collection('expense_documents')
			.getFullList({ filter: admin.filter('group = {:g}', { g: s.group.id }), sort: 'id' });
		expect(docs.map((d) => [d.id, d.expense]).sort()).toEqual(
			[
				[keep.id, expense.id],
				[add.id, expense.id]
			].sort()
		);
	});

	it('sets external ids once', async () => {
		const s = await setup();
		const { expense } = await create(
			s.alice,
			s.group.id,
			s.body({ externalId: 'row-1', externalSource: 'csv' })
		).then((envelope) => envelope as unknown as { expense: ExpenseResponse });
		expect(expense).toMatchObject({ external_id: 'row-1', external_source: 'csv' });

		const kept = await update(s.alice, s.group.id, expense.id, s.body({ title: 'Omitted' }));
		expect(kept).toMatchObject({ external_id: 'row-1', external_source: 'csv' });
		await update(
			s.alice,
			s.group.id,
			expense.id,
			s.body({ externalId: 'row-1', externalSource: 'csv' })
		);

		const changed = await fails(
			update(s.alice, s.group.id, expense.id, s.body({ externalId: 'row-2', externalSource: 'x' }))
		);
		expect(changed.status).toBe(400);
		expect(codes(changed)).toEqual({ externalId: 'immutable', externalSource: 'immutable' });

		const plain = await create(s.alice, s.group.id, s.body());
		const late = await fails(
			update(s.alice, s.group.id, plain.id, s.body({ externalId: 'row-9' }))
		);
		expect(codes(late)).toEqual({ externalId: 'immutable' });

		const again = (await create(
			s.alice,
			s.group.id,
			s.body({ externalId: 'row-1', externalSource: 'csv' })
		)) as unknown as { status: string; expense: { id: string } };
		expect([again.status, again.expense.id]).toEqual(['exists', expense.id]);
	});
});

describe('DELETE /api/bananasplit/groups/{groupId}/expenses/{expenseId}', () => {
	it('soft-deletes the expense, keeping its rows and documents until the purge, and logs it', async () => {
		const s = await setup();
		const doc = await uploadDocument(s.alice, s.group.id);
		const expense = await create(s.alice, s.group.id, s.body({ documents: [doc.id] }));
		const admin = await adminClient();
		const fileToken = await admin.files.getToken();
		const fileUrl = admin.files.getURL(
			await admin.collection('expense_documents').getOne(doc.id),
			doc.file,
			{ token: fileToken }
		);
		expect((await fetch(fileUrl)).status).toBe(200);

		await remove(s.bob, s.group.id, expense.id);

		const stored = await admin.collection('expenses').getOne(expense.id);
		expect(stored.deleted_at).not.toBe('');
		expect(stored.purge_at > stored.deleted_at).toBe(true);
		expect(stored.rev).toBe(expense.rev + 1);
		expect(await rowsOf(expense.id)).toHaveLength(
			expense.expand.expense_paid_for_via_expense.length
		);
		expect((await admin.collection('expense_documents').getOne(doc.id)).expense).toBe(expense.id);
		expect((await fetch(fileUrl)).status).toBe(200);
		expect((await activitiesOf(s.group.id)).at(-1)).toMatchObject({
			activity_type: 'DELETE_EXPENSE',
			user: s.bob.user.id,
			participant: s.pb.id,
			expense: expense.id,
			data: 'Dinner'
		});
		await remove(s.bob, s.group.id, expense.id);
		expect((await fails(remove(s.bob, s.group.id, newRecordId()))).status).toBe(404);
	});

	it('deletes expenses written before the route existed', async () => {
		const s = await setup();
		const { expense } = await createExpense(s.group, s.pa, [{ participant: s.pa, amount: 100 }]);
		await remove(s.alice, s.group.id, expense.id);
		const admin = await adminClient();
		expect((await admin.collection('expenses').getOne(expense.id)).deleted_at).not.toBe('');
	});
});

describe('atomicity', () => {
	/**
	 * Fault injection: cap activity data at 3 characters, so a write fails on its very last save
	 * (the activity entry) after the expense, rows and documents were written.
	 */
	async function withBrokenActivityLog(fn: () => Promise<void>) {
		const admin = await adminClient();
		const collection = await admin.collections.getOne('activities');
		const original = collection.fields;
		await admin.collections.update('activities', {
			fields: original.map((f) => (f.name === 'data' ? { ...f, max: 3 } : f))
		});
		try {
			await fn();
		} finally {
			await admin.collections.update('activities', { fields: original });
		}
	}

	it('leaves nothing behind when a write fails midway', async () => {
		const s = await setup();
		const admin = await adminClient();
		const doc = await uploadDocument(s.alice, s.group.id);
		const keptDoc = await uploadDocument(s.alice, s.group.id);
		const existing = await create(s.alice, s.group.id, s.body({ documents: [keptDoc.id] }));
		const before = await rowsOf(existing.id);
		const activities = (await activitiesOf(s.group.id)).length;

		// Each request must fail on the activity entry, not on anything before it.
		const lastSaveFailed = { data: 'validation_max_text_constraint' };
		await withBrokenActivityLog(async () => {
			const created = await fails(create(s.alice, s.group.id, s.body({ documents: [doc.id] })));
			expect(codes(created)).toEqual(lastSaveFailed);
			const updated = await fails(
				update(
					s.alice,
					s.group.id,
					existing.id,
					s.body({ amount: 5, documents: [doc.id], paidFor: [{ participant: s.pb.id, shares: 1 }] })
				)
			);
			expect(codes(updated)).toEqual(lastSaveFailed);
			const deleted = await fails(remove(s.alice, s.group.id, existing.id));
			expect(codes(deleted)).toEqual(lastSaveFailed);
		});

		const expenses = await admin
			.collection('expenses')
			.getFullList({ filter: admin.filter('group = {:g}', { g: s.group.id }) });
		expect(expenses.map((e) => [e.id, e.amount, e.rev])).toEqual([[existing.id, 1000, 1]]);
		expect(await rowsOf(existing.id)).toEqual(before);
		expect((await admin.collection('expense_documents').getOne(doc.id)).expense).toBe('');
		expect((await admin.collection('expense_documents').getOne(keptDoc.id)).expense).toBe(
			existing.id
		);
		expect(await activitiesOf(s.group.id)).toHaveLength(activities);
	});
});

describe('default date', () => {
	// UTC+14 and UTC-11 are 25 hours apart, so at least one of them is never on UTC's date.
	it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])(
		'is today in the server timezone (%s)',
		async (timeZone) => {
			await restartPocketBase({ TZ: timeZone });
			const s = await setup();
			const { expenseDate: _, ...body } = s.body();
			const expense = await create(s.alice, s.group.id, body);
			const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
			expect(expense.expense_date).toBe(today);
		}
	);
});
