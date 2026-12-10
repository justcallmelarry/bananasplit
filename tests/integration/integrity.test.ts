import { describe, expect, it } from 'vitest';
import { addGuest, createExpense, createGroup } from './fixtures.js';
import { adminClient, client, createUser } from './harness.js';

type Issue = {
	type: string;
	groupId: string;
	expenseId: string;
	participantId: string;
	detail: string;
};
type Report = {
	ok: boolean;
	checkedAt: string;
	groups: number;
	expenses: number;
	issues: Issue[];
};

const ROUTE = '/api/bananasplit/admin/integrity';

async function report(): Promise<Report> {
	const admin = await adminClient();
	return admin.send(ROUTE, { method: 'GET', requestKey: null });
}

async function groupWithExpense() {
	const owner = await createUser(undefined, { name: 'Owner' });
	const { group, participantOf } = await createGroup(owner);
	const alice = participantOf[owner.user.id];
	const bob = await addGuest(group, 'Bob');
	const { expense, rows } = await createExpense(group, alice, [
		{ participant: alice, amount: 500 },
		{ participant: bob, amount: 500 }
	]);
	return { owner, group, alice, bob, expense, rows };
}

describe('integrity check', () => {
	it('reports a clean database as ok', async () => {
		const { group } = await groupWithExpense();
		const result = await report();
		expect(result).toMatchObject({ ok: true, issues: [] });
		expect(result.groups).toBeGreaterThanOrEqual(1);
		expect(result.expenses).toBeGreaterThanOrEqual(1);
		expect(Number.isNaN(Date.parse(result.checkedAt))).toBe(false);
		expect(result.issues.filter((issue) => issue.groupId === group.id)).toEqual([]);
	});

	it('finds owed amounts that do not add up and the balances they unbalance', async () => {
		const admin = await adminClient();
		const { group, expense, rows } = await groupWithExpense();
		await admin.collection('expense_paid_for').update(rows[0].id, { amount: 501 });

		const issues = (await report()).issues.filter((issue) => issue.groupId === group.id);
		expect(issues.map((issue) => issue.type).sort()).toEqual([
			'balances-not-zero',
			'owed-sum-mismatch'
		]);
		expect(issues.find((issue) => issue.type === 'owed-sum-mismatch')).toMatchObject({
			expenseId: expense.id
		});
	});

	it('finds an expense without any owed rows', async () => {
		const admin = await adminClient();
		const { group, expense, rows } = await groupWithExpense();
		for (const row of rows) await admin.collection('expense_paid_for').delete(row.id);

		const issues = (await report()).issues.filter((issue) => issue.groupId === group.id);
		expect(issues.map((issue) => [issue.type, issue.expenseId])).toContainEqual([
			'owed-sum-mismatch',
			expense.id
		]);
	});

	it('finds a paid-for row and a payer outside the expense group', async () => {
		const admin = await adminClient();
		const { group, alice, expense, rows } = await groupWithExpense();
		const stranger = await addGuest((await groupWithExpense()).group, 'Stranger');
		await admin.collection('expense_paid_for').update(rows[1].id, { participant: stranger.id });
		await admin.collection('expenses').update(expense.id, { paid_by: stranger.id });

		const issues = (await report()).issues.filter((issue) => issue.groupId === group.id);
		const foreign = issues.filter((issue) => issue.type === 'foreign-participant');
		expect(foreign.map((issue) => issue.participantId)).toEqual([stranger.id, stranger.id]);
		expect(foreign.every((issue) => issue.expenseId === expense.id)).toBe(true);
		expect(alice.id).not.toBe(stranger.id);
	});

	it('is for superusers only', async () => {
		const owner = await createUser();
		await expect(owner.pb.send(ROUTE, { method: 'GET', requestKey: null })).rejects.toMatchObject({
			status: 403
		});
		await expect(client().send(ROUTE, { method: 'GET', requestKey: null })).rejects.toMatchObject({
			status: 401
		});
	});

	it('runs daily from a cron job', async () => {
		const admin = await adminClient();
		const crons = (await admin.send('/api/crons', { method: 'GET' })) as { id: string }[];
		expect(crons.map((cron) => cron.id)).toContain('integrityCheck');
		await admin.send('/api/crons/integrityCheck', { method: 'POST' });

		let logged = false;
		for (let attempt = 0; attempt < 50 && !logged; attempt++) {
			const logs = await admin.logs.getList(1, 20, {
				filter: 'message ~ "integrity check finished"'
			});
			logged = logs.items.length > 0;
			if (!logged) await new Promise((resolve) => setTimeout(resolve, 200));
		}
		expect(logged).toBe(true);
	});
});
