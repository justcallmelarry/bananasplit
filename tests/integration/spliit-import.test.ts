/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { getBalances } from '../../src/lib/balances.js';
import { adminClient, createUser } from './harness.js';
import type { TestUser } from './fixtures.js';

const read = (name: string) =>
	JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));
const fixture = () => read('spliit-export.json');
const expected = read('spliit-export.expected.json') as {
	participants: Record<string, string>;
	owed: Record<string, Record<string, number>>;
};

type Report = {
	groupId: string;
	newGroup: boolean;
	participantsCreated: number;
	created: number;
	exists: number;
	deleted: number;
	recomputed: number;
	recurringIgnored: number;
	skipped: { index: number; id: string; title: string; errors: Record<string, string> }[];
	skippedCount: number;
};

const ROUTE = '/api/bananasplit/groups/import';
const send = (user: TestUser, body: Record<string, unknown>) =>
	user.pb.send<Report>(ROUTE, { method: 'POST', body });

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (err) {
		if (err instanceof ClientResponseError) return err;
		throw err;
	}
	throw new Error('expected the request to fail');
}

const ADA = expected.participants.Ada;
const asAda = (extra: Record<string, unknown> = {}) => ({ data: fixture(), me: ADA, ...extra });

async function groupCount() {
	const admin = await adminClient();
	return (await admin.collection('groups').getList(1, 1)).totalItems;
}

async function spliitExpenseCount() {
	const admin = await adminClient();
	return (
		await admin.collection('expenses').getList(1, 1, { filter: 'external_source = "spliit"' })
	).totalItems;
}

async function load(groupId: string) {
	const admin = await adminClient();
	const [group, participants, expenses, owedRows, activities, series] = await Promise.all([
		admin.collection('groups').getOne(groupId),
		admin.collection('participants').getFullList({ filter: `group = "${groupId}"` }),
		admin.collection('expenses').getFullList({ filter: `group = "${groupId}"`, sort: 'created' }),
		admin.collection('expense_paid_for').getFullList({ filter: `expense.group = "${groupId}"` }),
		admin.collection('activities').getFullList({ filter: `group = "${groupId}"` }),
		admin.collection('recurring_series').getFullList({ filter: `group = "${groupId}"` })
	]);
	return { group, participants, expenses, owedRows, activities, series };
}

describe('importing a Spliit export (bananasplit#45)', () => {
	it('creates the group, the participants and every expense, and the caller is the one they chose', async () => {
		const user = await createUser(undefined, { name: 'Ada Lovelace' });
		const report = await send(user, asAda());
		expect(report).toMatchObject({
			newGroup: true,
			participantsCreated: 4,
			created: 13,
			exists: 0,
			deleted: 0,
			recurringIgnored: 1,
			skippedCount: 0
		});

		const { group, participants, expenses } = await load(report.groupId);
		expect(group).toMatchObject({
			name: 'Ski trip',
			information: 'Cabin, lifts and too much fondue',
			currency: '€',
			currency_code: 'EUR',
			owner: user.user.id
		});
		expect(group.members).toEqual([user.user.id]);
		expect(participants.map((p) => p.name).sort()).toEqual(['Ada', 'Bo', 'Cy', 'Dee']);
		expect(participants.filter((p) => p.user).map((p) => [p.name, p.user])).toEqual([
			['Ada', user.user.id]
		]);
		expect(expenses).toHaveLength(13);
	});

	it('stores the owed amounts Spliit computed, so balances equal Spliit’s to the cent', async () => {
		const user = await createUser();
		const report = await send(user, asAda());
		const { participants, expenses, owedRows } = await load(report.groupId);

		const spliitIdOf = new Map(
			participants.map((p) => [p.id, expected.participants[p.name as string]])
		);
		const expenseBySpliitId = new Map(expenses.map((e) => [e.external_id as string, e]));
		for (const [spliitExpense, owed] of Object.entries(expected.owed)) {
			const expense = expenseBySpliitId.get(spliitExpense)!;
			const stored = Object.fromEntries(
				owedRows
					.filter((row) => row.expense === expense.id)
					.map((row) => [spliitIdOf.get(row.participant)!, row.amount as number])
			);
			expect(stored, expense.title).toEqual(owed);
			expect(Object.values(stored).reduce((a, b) => a + b, 0)).toBe(expense.amount);
		}

		const ledger = expenses.map((e) => ({
			id: e.id,
			amount: e.amount as number,
			paidBy: spliitIdOf.get(e.paid_by)!,
			owed: Object.entries(expected.owed[e.external_id as string]).map(
				([participantId, amount]) => ({
					participantId,
					amount
				})
			)
		}));
		const spliit = getBalances(ledger);
		const stored = getBalances(
			expenses.map((e) => ({
				id: e.id,
				amount: e.amount as number,
				paidBy: spliitIdOf.get(e.paid_by)!,
				owed: owedRows
					.filter((row) => row.expense === e.id)
					.map((row) => ({
						participantId: spliitIdOf.get(row.participant)!,
						amount: row.amount as number
					}))
			}))
		);
		expect(stored).toEqual(spliit);
		expect(Object.values(stored).reduce((sum, b) => sum + b.total, 0)).toBe(0);
	});

	it('keeps what an expense says: date, payer, split inputs, category, foreign amount and notes', async () => {
		const user = await createUser();
		const report = await send(user, asAda());
		const { participants, expenses, owedRows } = await load(report.groupId);
		const byTitle = new Map(expenses.map((e) => [e.title as string, e]));
		const name = (id: string) => participants.find((p) => p.id === id)!.name;
		const categoryKey = async (id: string) =>
			(await (await adminClient()).collection('categories').getOne(id)).key as string;

		const dinner = byTitle.get('Dinner out')!;
		expect(dinner).toMatchObject({
			expense_date: '2026-01-04',
			amount: 10001,
			split_mode: 'EVENLY',
			notes: 'Birthday',
			is_reimbursement: false,
			external_source: 'spliit',
			recurrence_rule: 'NONE'
		});
		expect(name(dinner.paid_by)).toBe('Bo');
		expect(await categoryKey(dinner.category)).toBe('food-and-drink.dining-out');

		const cabin = byTitle.get('Cabin')!;
		expect(cabin.split_mode).toBe('BY_SHARES');
		expect(
			owedRows
				.filter((r) => r.expense === cabin.id)
				.map((r) => [name(r.participant), r.shares])
				.sort()
		).toEqual([
			['Ada', 100],
			['Bo', 200],
			['Cy', 150],
			['Dee', 50]
		]);

		const souvenirs = byTitle.get('Souvenirs')!;
		expect(souvenirs).toMatchObject({
			original_amount: 5000,
			original_currency: 'USD',
			conversion_rate: 0.9234
		});

		expect(byTitle.get('Paying Ada back')!.is_reimbursement).toBe(true);
		expect(byTitle.get('Refund from the airline')!.amount).toBe(-9500);
		expect(await categoryKey(byTitle.get('Something odd')!.category)).toBe('uncategorized.general');
		expect(await categoryKey(byTitle.get('Snacks')!.category)).toBe('uncategorized.general');
	});

	it('numbers the expenses 1, 2, 3, … oldest first (bananasplit#192)', async () => {
		const user = await createUser(undefined, { name: 'Ada Lovelace' });
		const report = await send(user, asAda());
		const { expenses } = await load(report.groupId);
		const byNumber = expenses.slice().sort((a, b) => a.number - b.number);
		expect(byNumber.map((e) => e.number)).toEqual(expenses.map((_, i) => i + 1));
		const dates = byNumber.map((e) => e.expense_date);
		expect(dates).toEqual(dates.slice().sort());
	});

	it('makes no recurring series, whatever the export said, and imports the history as plain expenses', async () => {
		const user = await createUser();
		const report = await send(user, asAda());
		const { series, expenses } = await load(report.groupId);
		expect(series).toEqual([]);
		expect(expenses.every((e) => e.recurrence_rule === 'NONE' && !e.series)).toBe(true);
	});

	it('writes one log entry for the whole run and does not bring Spliit’s log along', async () => {
		const user = await createUser();
		const report = await send(user, asAda());
		const { activities, participants } = await load(report.groupId);
		expect(activities).toHaveLength(1);
		expect(activities[0]).toMatchObject({
			activity_type: 'EXPENSES_BATCH_CREATED',
			user: user.user.id,
			participant: participants.find((p) => p.name === 'Ada')!.id
		});
		expect(JSON.parse(activities[0].data)).toEqual({
			source: 'spliit',
			created: 13,
			exists: 0,
			skipped: 0
		});
	});

	it('creates nothing a second time: into the same group the run finds everything it made', async () => {
		const user = await createUser();
		const first = await send(user, asAda());
		const second = await send(user, { data: fixture(), groupId: first.groupId });
		expect(second).toMatchObject({
			groupId: first.groupId,
			newGroup: false,
			participantsCreated: 0,
			created: 0,
			exists: 13
		});
		const { expenses, participants, owedRows } = await load(first.groupId);
		expect(expenses).toHaveLength(13);
		expect(participants).toHaveLength(4);
		expect(owedRows.length).toBe(
			Object.values(expected.owed).reduce((n, row) => n + Object.keys(row).length, 0)
		);
	});

	it('adds only what is new when the export has grown, and skips what was deleted since', async () => {
		const user = await createUser();
		const first = await send(user, asAda());
		const admin = await adminClient();
		const gone = await admin
			.collection('expenses')
			.getFirstListItem(`group = "${first.groupId}" && title = "Snacks"`);
		await user.pb.send(`/api/bananasplit/groups/${first.groupId}/expenses/${gone.id}`, {
			method: 'DELETE'
		});

		const grown = fixture();
		grown.expenses.push({
			...grown.expenses[0],
			id: 'brand-new-spliit-expense',
			title: 'Breakfast',
			amount: 1250
		});
		const again = await send(user, { data: grown, groupId: first.groupId });
		expect(again).toMatchObject({ created: 1, exists: 12, deleted: 1 });
	});

	it('matches participants of an existing group by name and adds the ones it lacks', async () => {
		const user = await createUser();
		const made = await user.pb.send<{ id: string }>('/api/bananasplit/groups', {
			method: 'POST',
			body: {
				name: 'Mine',
				currency: '€',
				currencyCode: 'EUR',
				participants: [{ name: 'ada' }, { name: 'Bo' }],
				me: 0
			}
		});
		const report = await send(user, { data: fixture(), groupId: made.id });
		expect(report).toMatchObject({ newGroup: false, participantsCreated: 2, created: 13 });
		const { participants } = await load(made.id);
		expect(participants.map((p) => p.name).sort()).toEqual(['Bo', 'Cy', 'Dee', 'ada']);
	});

	it('refuses an existing group in another currency', async () => {
		const user = await createUser();
		const made = await user.pb.send<{ id: string }>('/api/bananasplit/groups', {
			method: 'POST',
			body: {
				name: 'Dollars',
				currency: '$',
				currencyCode: 'USD',
				participants: [{ name: 'Ada' }],
				me: 0
			}
		});
		const err = await failure(send(user, { data: fixture(), groupId: made.id }));
		expect(err.status).toBe(400);
		expect(err.response.data.currency.code).toBe('mismatch');
		expect((await load(made.id)).expenses).toEqual([]);
	});
});

describe('what the import refuses, and leaves no trace of', () => {
	it('something that is not a Spliit export', async () => {
		const user = await createUser();
		const before = await groupCount();
		for (const data of [
			null,
			'hello',
			[],
			{},
			{ name: 'x', currency: '€', participants: 'no', expenses: [] }
		]) {
			const err = await failure(send(user, { data, me: 'x' }));
			expect(err.status).toBe(400);
			expect(err.response.data.data.code).toBe('notAnExport');
		}
		const noPeople = fixture();
		noPeople.participants = [];
		expect((await failure(send(user, { data: noPeople, me: 'x' }))).response.data.data.code).toBe(
			'noParticipants'
		);
		expect(await groupCount()).toBe(before);
	});

	it('a participant chosen as the caller who is not in the export', async () => {
		const user = await createUser();
		const before = await groupCount();
		for (const me of [undefined, '', 'someone-else']) {
			const err = await failure(send(user, { data: fixture(), me }));
			expect(err.status).toBe(400);
			expect(err.response.data.me.code).toBe('meRequired');
		}
		expect(await groupCount()).toBe(before);
	});

	it('invalid rows, all of them listed, without creating anything', async () => {
		const user = await createUser();
		const before = await groupCount();
		const imported = await spliitExpenseCount();
		const data = fixture();
		const base = data.expenses[0];
		data.expenses.push(
			{
				...base,
				id: 'bad-1',
				title: 'Late split',
				amount: 1000,
				splitMode: 'BY_AMOUNT',
				paidFor: [{ participantId: ADA, shares: 300 }]
			},
			{ ...base, id: 'bad-2', title: 'x' },
			{ ...base, id: 'bad-3', paidById: 'nobody' },
			{ ...base, id: 'bad-4', amount: 0 },
			{ ...base, id: 'bad-5', expenseDate: 'yesterday' },
			{ ...base, id: '', title: 'No id' }
		);
		const err = await failure(send(user, { data, me: ADA }));
		expect(err.status).toBe(400);
		expect(err.response.data.expenses.code).toBe('invalidRows');
		expect(err.response.rowCount).toBe(6);
		const rows = err.response.rows as Report['skipped'];
		expect(rows.map((r) => r.id)).toEqual(['bad-1', 'bad-2', 'bad-3', 'bad-4', 'bad-5', '']);
		expect(rows[0].errors).toHaveProperty('paidFor');
		expect(rows[1].errors).toHaveProperty('title');
		expect(rows[3].errors).toHaveProperty('amount');
		expect(await groupCount()).toBe(before);
		expect(await spliitExpenseCount()).toBe(imported);
	});

	it('invalid rows are skipped when asked, and reported', async () => {
		const user = await createUser();
		const data = fixture();
		data.expenses.push({ ...data.expenses[0], id: 'bad-1', title: 'x' });
		const report = await send(user, { data, me: ADA, skipInvalid: true });
		expect(report).toMatchObject({ created: 13, skippedCount: 1 });
		expect(report.skipped.map((r) => r.id)).toEqual(['bad-1']);
		const { activities } = await load(report.groupId);
		expect(JSON.parse(activities[0].data)).toMatchObject({ created: 13, skipped: 1 });
	});

	it('group fields that the app would not accept', async () => {
		const user = await createUser();
		const data = fixture();
		data.name = 'x';
		data.participants[1].name = data.participants[0].name;
		const err = await failure(send(user, { data, me: ADA }));
		expect(err.status).toBe(400);
		expect(err.response.data.name.code).toBe('min2');
		expect(err.response.data['participants.1.name'].code).toBe('duplicateParticipantName');
	});

	it('an export with too many expenses, and a body that is too big', async () => {
		const user = await createUser();
		const data = fixture();
		data.expenses = Array.from({ length: 10_001 }, (_, i) => ({
			...fixture().expenses[0],
			id: `e${i}`
		}));
		expect((await failure(send(user, { data, me: ADA }))).status).toBe(413);

		const huge = fixture();
		huge.information = 'x'.repeat(25 * 1024 * 1024);
		expect((await failure(send(user, { data: huge, me: ADA }))).status).toBe(413);
	});

	it('someone who is not in the group they import into', async () => {
		const owner = await createUser();
		const stranger = await createUser();
		const made = await owner.pb.send<{ id: string }>('/api/bananasplit/groups', {
			method: 'POST',
			body: {
				name: 'Private',
				currency: '€',
				currencyCode: 'EUR',
				participants: [{ name: 'Ada' }],
				me: 0
			}
		});
		expect((await failure(send(stranger, { data: fixture(), groupId: made.id }))).status).toBe(404);
	});
});

describe('into a group of someone else’s', () => {
	it('is for members, who may add to it, and not for a group scheduled for deletion', async () => {
		const owner = await createUser();
		const member = await createUser();
		const made = await owner.pb.send<{ id: string }>('/api/bananasplit/groups', {
			method: 'POST',
			body: {
				name: 'Shared',
				currency: '€',
				currencyCode: 'EUR',
				participants: [{ name: 'Ada' }],
				me: 0
			}
		});
		const admin = await adminClient();
		await admin.collection('groups').update(made.id, { 'members+': member.user.id });

		const report = await send(member, { data: fixture(), groupId: made.id });
		expect(report.created).toBe(13);
		const { activities, participants } = await load(made.id);
		expect(activities[0].user).toBe(member.user.id);
		expect(participants.filter((p) => p.user)).toHaveLength(1);

		await admin.collection('groups').update(made.id, { delete_at: '2999-01-01 00:00:00.000Z' });
		expect((await failure(send(owner, { data: fixture(), groupId: made.id }))).status).toBe(423);
	});
});

describe('size', () => {
	it('imports a couple of thousand expenses in one go', async () => {
		const user = await createUser();
		const data = fixture();
		const template = data.expenses.filter(
			(e: { recurrenceRule: string }) => e.recurrenceRule === 'NONE'
		);
		data.expenses = Array.from({ length: 2000 }, (_, i) => ({
			...template[i % template.length],
			id: `bulk-${i}`,
			createdAt: undefined
		}));
		const report = await send(user, { data, me: ADA });
		expect(report.created).toBe(2000);
		expect((await load(report.groupId)).expenses).toHaveLength(2000);
	});
});
