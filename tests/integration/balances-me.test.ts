/// <reference types="node" />
import type { RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { getBalances, type LedgerExpense } from '../../src/lib/balances.js';
import { addGuest, createExpense, createGroup, type TestUser } from './fixtures.js';
import { adminClient, client, createUser } from './harness.js';

const ROUTE = '/api/bananasplit/balances/me';

type Entry = {
	groupId: string;
	groupName: string;
	currency: string;
	currencyCode: string;
	balance: number;
};

const mine = (user: TestUser) =>
	user.pb.send<{ groups: Entry[] }>(ROUTE, {}).then(({ groups }) => groups);

/** What the balances library says for one participant, from the stored rows alone. */
async function libraryBalance(group: RecordModel, participant: RecordModel): Promise<number> {
	const admin = await adminClient();
	const expenses = await admin.collection('expenses').getFullList({
		filter: admin.filter('group = {:g}', { g: group.id }),
		expand: 'expense_paid_for_via_expense'
	});
	const ledger: LedgerExpense[] = expenses.map((expense) => ({
		id: expense.id,
		amount: expense.amount,
		paidBy: expense.paid_by,
		owed: (expense.expand?.expense_paid_for_via_expense ?? []).map((row: RecordModel) => ({
			participantId: row.participant,
			amount: row.amount
		}))
	}));
	return getBalances(ledger)[participant.id]?.total ?? 0;
}

describe('GET /api/bananasplit/balances/me', () => {
	it('equals the balances library in every group, and never mixes currencies', async () => {
		const alice = await createUser(undefined, { name: 'Alice' });
		const bob = await createUser(undefined, { name: 'Bob' });
		const trip = await createGroup(alice, [bob], { name: 'Trip' });
		const flat = await createGroup(alice, [bob], {
			name: 'Flat',
			currency: '$',
			currency_code: 'USD'
		});
		const points = await createGroup(alice, [], {
			name: 'Points',
			currency: 'pts',
			currency_code: ''
		});
		const carol = await addGuest(trip.group, 'Carol');

		const a = (g: typeof trip) => g.participantOf[alice.user.id];
		const b = (g: typeof trip) => g.participantOf[bob.user.id];
		await createExpense(trip.group, a(trip), [
			{ participant: a(trip), amount: 334 },
			{ participant: b(trip), amount: 333 },
			{ participant: carol, amount: 333 }
		]);
		await createExpense(trip.group, b(trip), [
			{ participant: a(trip), amount: 1250 },
			{ participant: b(trip), amount: 1250 }
		]);
		await createExpense(
			trip.group,
			carol,
			[
				{ participant: a(trip), amount: 700 },
				{ participant: carol, amount: 300 }
			],
			{ is_reimbursement: true }
		);
		await createExpense(flat.group, a(flat), [
			{ participant: a(flat), amount: 5000 },
			{ participant: b(flat), amount: 5001 }
		]);
		await createExpense(points.group, a(points), [{ participant: a(points), amount: 40 }]);

		const groups = await mine(alice);
		expect(groups.map((g) => g.groupName).sort()).toEqual(['Flat', 'Points', 'Trip']);
		for (const [group, expected] of [
			[trip, 'EUR'],
			[flat, 'USD'],
			[points, '']
		] as const) {
			const entry = groups.find((g) => g.groupId === group.group.id)!;
			expect(entry.currencyCode).toBe(expected);
			expect(entry.currency).toBe(group.group.currency);
			expect(entry.balance).toBe(await libraryBalance(group.group, a(group)));
		}

		const bobs = await mine(bob);
		expect(bobs.map((g) => g.groupName).sort()).toEqual(['Flat', 'Trip']);
		for (const group of [trip, flat]) {
			expect(bobs.find((g) => g.groupId === group.group.id)!.balance).toBe(
				await libraryBalance(group.group, b(group))
			);
		}
	});

	it('gives a worked example: paid minus owed, reimbursements included', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const { group, participantOf } = await createGroup(alice, [bob]);
		const pa = participantOf[alice.user.id];
		const pb = participantOf[bob.user.id];
		await createExpense(group, pa, [
			{ participant: pa, amount: 1000 },
			{ participant: pb, amount: 1000 }
		]);
		expect((await mine(alice))[0].balance).toBe(1000);
		expect((await mine(bob))[0].balance).toBe(-1000);

		await createExpense(group, pb, [{ participant: pa, amount: 1000 }], { is_reimbursement: true });
		expect((await mine(alice))[0].balance).toBe(0);
		expect((await mine(bob))[0].balance).toBe(0);
	});

	it('is zero for a group without expenses and leaves out groups the caller is not in', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const empty = await createGroup(alice, []);
		const secret = await createGroup(bob, []);
		await createExpense(secret.group, secret.participantOf[bob.user.id], [
			{ participant: secret.participantOf[bob.user.id], amount: 900 }
		]);

		const groups = await mine(alice);
		expect(groups).toEqual([expect.objectContaining({ groupId: empty.group.id, balance: 0 })]);
	});

	it('leaves out a group scheduled for deletion and one where the caller has no participant', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const doomed = await createGroup(alice, []);
		const unlinked = await createGroup(bob, []);
		const admin = await adminClient();
		await admin.collection('groups').update(doomed.group.id, {
			delete_at: '2030-01-01 00:00:00.000Z'
		});
		await admin
			.collection('groups')
			.update(unlinked.group.id, { members: [bob.user.id, alice.user.id] });
		expect(await mine(alice)).toEqual([]);
	});

	it('refuses anonymous callers', async () => {
		await expect(client().send(ROUTE, {})).rejects.toMatchObject({ status: 401 });
	});
});
