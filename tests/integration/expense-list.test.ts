/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createExpense, createGroup } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

type PaidForRow = RecordModel & { participant: string; shares: number; amount: number };
type Expense = RecordModel & { expand?: { expense_paid_for_via_expense?: PaidForRow[] } };
type Page = { items: Expense[]; nextCursor: string | null };

const listUrl = (groupId: string, query: Record<string, string | number> = {}) => {
	const params = new URLSearchParams(
		Object.entries(query).map(([k, v]) => [k, String(v)] as [string, string])
	);
	const qs = params.toString();
	return `/api/bananasplit/groups/${groupId}/expenses${qs ? `?${qs}` : ''}`;
};

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (err) {
		if (!(err instanceof ClientResponseError)) throw err;
		const data = (err.response.data ?? {}) as Record<string, { code: string }>;
		return {
			status: err.status,
			codes: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.code]))
		};
	}
	throw new Error('expected the request to fail');
}

async function world() {
	const alice = await createUser(undefined, { name: 'Alice' });
	const bob = await createUser(undefined, { name: 'Bob' });
	const { group, participantOf } = await createGroup(alice, [bob]);
	const a = participantOf[alice.user.id];
	const b = participantOf[bob.user.id];
	const guest = await addGuest(group, 'Gus');
	const list = (query: Record<string, string | number> = {}) =>
		alice.pb.send<Page>(listUrl(group.id, query), {});
	return { alice, bob, group, a, b, guest, list };
}

/** Every page, following the cursors. */
async function all(list: (q: Record<string, string | number>) => Promise<Page>, limit: number) {
	const seen: Expense[] = [];
	let cursor: string | null = '';
	do {
		const page: Page = await list(cursor ? { limit, cursor } : { limit });
		seen.push(...page.items);
		cursor = page.nextCursor;
	} while (cursor);
	return seen;
}

describe('GET /api/bananasplit/groups/{groupId}/expenses (bananasplit#162)', () => {
	it('lists newest first, then by id, with the shares in the shape the write routes answer with', async () => {
		const w = await world();
		const older = await createExpense(w.group, w.a, [{ participant: w.a, amount: 500 }], {
			expense_date: '2026-09-01',
			title: 'Older'
		});
		await createExpense(
			w.group,
			w.a,
			[
				{ participant: w.a, amount: 600 },
				{ participant: w.b, amount: 600 }
			],
			{ expense_date: '2026-09-03', title: 'Newer' }
		);

		const page = await w.list();

		expect(page.nextCursor).toBeNull();
		expect(page.items.map((e) => e.title)).toEqual(['Newer', 'Older']);
		const shares = page.items[0].expand?.expense_paid_for_via_expense ?? [];
		expect(shares.map((r) => [r.participant, r.amount]).sort()).toEqual(
			[
				[w.a.id, 600],
				[w.b.id, 600]
			].sort()
		);

		const single = await w.alice.pb.send<Expense>(
			`/api/bananasplit/groups/${w.group.id}/expenses/${older.expense.id}`,
			{
				method: 'PUT',
				body: {
					expenseDate: '2026-09-01',
					title: 'Older',
					amount: 500,
					paidBy: w.a.id,
					paidFor: [{ participant: w.a.id, shares: 100 }],
					splitMode: 'EVENLY'
				}
			}
		);
		const listed = (await w.list()).items.find((e) => e.id === older.expense.id)!;
		expect(Object.keys(listed).sort()).toEqual(Object.keys(single).sort());
		expect(Object.keys(listed.expand ?? {}).sort()).toEqual(
			Object.keys(single.expand ?? {}).sort()
		);
	});

	it('pages with the cursor through every row exactly once, also when rows are added meanwhile', async () => {
		const w = await world();
		const ids: string[] = [];
		for (const day of ['01', '02', '02', '02', '03', '04', '04']) {
			const { expense } = await createExpense(w.group, w.a, [{ participant: w.a, amount: 100 }], {
				expense_date: `2026-09-${day}`
			});
			ids.push(expense.id);
		}

		const first = await w.list({ limit: 3 });
		expect(first.items).toHaveLength(3);
		expect(first.nextCursor).toMatch(/^2026-09-\d{2}_[a-z0-9]{15}$/);
		// A row dated after the cursor appears on no later page; one before it does.
		await createExpense(w.group, w.a, [{ participant: w.a, amount: 100 }], {
			expense_date: '2026-09-05',
			title: 'Late newest'
		});
		const { expense: oldest } = await createExpense(
			w.group,
			w.a,
			[{ participant: w.a, amount: 100 }],
			{ expense_date: '2026-08-01', title: 'Late oldest' }
		);

		const rest: Expense[] = [];
		let cursor = first.nextCursor;
		while (cursor) {
			const page = await w.list({ limit: 3, cursor });
			rest.push(...page.items);
			cursor = page.nextCursor;
		}
		const seen = [...first.items, ...rest].map((e) => e.id);
		expect(new Set(seen).size).toBe(seen.length);
		expect(seen.sort()).toEqual([...ids, oldest.id].sort());

		const everything = await all(w.list, 2);
		const order = everything.map((e) => [e.expense_date as string, e.id]);
		const sorted = [...order].sort((x, y) =>
			x[0] === y[0] ? (x[1] < y[1] ? 1 : -1) : x[0] < y[0] ? 1 : -1
		);
		expect(order).toEqual(sorted);
	});

	it('filters by dates, source, category and participant (by name or id)', async () => {
		const w = await world();
		const admin = await adminClient();
		const groceries = await admin
			.collection('categories')
			.getFirstListItem(`key = "food-and-drink.groceries"`);
		await createExpense(w.group, w.a, [{ participant: w.a, amount: 100 }], {
			expense_date: '2026-08-31',
			title: 'August'
		});
		await createExpense(w.group, w.a, [{ participant: w.a, amount: 100 }], {
			expense_date: '2026-09-10',
			title: 'Shop',
			category: groceries.id
		});
		await createExpense(w.group, w.a, [{ participant: w.a, amount: 100 }], {
			expense_date: '2026-09-11',
			title: 'Imported',
			external_source: 'bank',
			external_id: 'tx-1'
		});
		await createExpense(w.group, w.guest, [{ participant: w.b, amount: 100 }], {
			expense_date: '2026-09-12',
			title: 'Gus paid for Bob'
		});

		const titles = async (query: Record<string, string>) =>
			(await w.list(query)).items.map((e) => e.title).sort();

		expect(await titles({ from: '2026-09-01', to: '2026-09-11' })).toEqual(['Imported', 'Shop']);
		expect(await titles({ source: 'bank' })).toEqual(['Imported']);
		expect(await titles({ category: 'food-and-drink.groceries' })).toEqual(['Shop']);
		expect(await titles({ category: groceries.id })).toEqual(['Shop']);
		expect(await titles({ participant: 'Bob' })).toEqual(['Gus paid for Bob']);
		expect(await titles({ participant: w.guest.id })).toEqual(['Gus paid for Bob']);
	});

	it('leaves deleted expenses out', async () => {
		const w = await world();
		const { expense } = await createExpense(w.group, w.a, [{ participant: w.a, amount: 100 }]);
		await w.alice.pb.send(`/api/bananasplit/groups/${w.group.id}/expenses/${expense.id}`, {
			method: 'DELETE'
		});
		expect((await w.list()).items).toEqual([]);
	});

	it('refuses a bad query with the fields that are wrong', async () => {
		const w = await world();
		expect(
			await failure(
				w.list({
					limit: 500,
					from: '2026-02-30',
					cursor: 'nope',
					participant: 'Nobody',
					category: 'no.such'
				})
			)
		).toEqual({
			status: 400,
			codes: {
				limit: 'invalid',
				from: 'invalidDate',
				cursor: 'invalid',
				participant: 'invalid',
				category: 'invalid'
			}
		});
		expect(await failure(w.list({ from: '2026-09-02', to: '2026-09-01' }))).toEqual({
			status: 400,
			codes: { to: 'beforeFrom' }
		});
	});

	it('answers 404 to someone outside the group', async () => {
		const w = await world();
		const stranger = await createUser();
		expect((await failure(stranger.pb.send(listUrl(w.group.id), {}))).status).toBe(404);
	});
});
