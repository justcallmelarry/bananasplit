/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { createExpense, createGroup, type TestUser } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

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

const base = (id: string) => `/api/bananasplit/groups/${id}`;
const archive = (user: TestUser, id: string) =>
	user.pb.send<{ archivedAt: string }>(`${base(id)}/archive`, { method: 'POST' });
const unarchive = (user: TestUser, id: string) =>
	user.pb.send(`${base(id)}/archive`, { method: 'DELETE' });

const getGroup = async (id: string) => (await adminClient()).collection('groups').getOne(id);

async function activities(groupId: string, type: string) {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: admin.filter('group = {:g} && activity_type = {:t}', { g: groupId, t: type })
	});
}

async function world() {
	const [owner, member, stranger] = [await createUser(), await createUser(), await createUser()];
	const made = await createGroup(owner, [member]);
	return { owner, member, stranger, ...made };
}

type World = Awaited<ReturnType<typeof world>>;

async function withSeries(w: World, nextDate: string) {
	const payer = w.participantOf[w.owner.user.id];
	const { expense } = await createExpense(w.group, payer, [{ participant: payer, amount: 500 }]);
	const admin = await adminClient();
	const series = await admin.collection('recurring_series').create({
		group: w.group.id,
		rule: 'DAILY',
		next_date: nextDate,
		status: 'active',
		last_expense: expense.id,
		occurrences: 1,
		rev: 1
	});
	return { expense, series };
}

const expenseCount = async (groupId: string) => {
	const admin = await adminClient();
	return (
		await admin.collection('expenses').getFullList({
			filter: admin.filter('group = {:g}', { g: groupId })
		})
	).length;
};

async function runRecurringJob(control: World) {
	const admin = await adminClient();
	const before = await expenseCount(control.group.id);
	await admin.send('/api/crons/materializeRecurring', { method: 'POST', requestKey: null });
	for (let attempt = 0; attempt < 100; attempt++) {
		if ((await expenseCount(control.group.id)) > before) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error('the recurring job did not run');
}

describe('archiving and unarchiving', () => {
	it('the owner archives, and the date and one log entry are kept when asked again', async () => {
		const w = await world();
		const before = Date.now();

		const { archivedAt } = await archive(w.owner, w.group.id);

		expect(Math.abs(Date.parse(archivedAt.replace(' ', 'T')) - before)).toBeLessThan(60_000);
		expect((await getGroup(w.group.id)).archived_at).toBe(archivedAt);
		const again = await archive(w.owner, w.group.id);
		expect(again.archivedAt).toBe(archivedAt);
		const rows = await activities(w.group.id, 'ARCHIVE_GROUP');
		expect(rows).toHaveLength(1);
		expect(rows[0].user).toBe(w.owner.user.id);
		expect(rows[0].participant).toBe(w.participantOf[w.owner.user.id].id);
	});

	it('the owner unarchives; unarchiving an active group changes nothing and logs nothing', async () => {
		const w = await world();
		await unarchive(w.owner, w.group.id);
		expect(await activities(w.group.id, 'UNARCHIVE_GROUP')).toHaveLength(0);

		await archive(w.owner, w.group.id);
		await unarchive(w.owner, w.group.id);

		expect((await getGroup(w.group.id)).archived_at).toBe('');
		expect(await activities(w.group.id, 'UNARCHIVE_GROUP')).toHaveLength(1);
	});

	it('a member gets 403, a stranger 404, and the group stays as it was', async () => {
		const w = await world();
		expect((await fails(archive(w.member, w.group.id))).status).toBe(403);
		expect((await fails(archive(w.stranger, w.group.id))).status).toBe(404);
		expect((await getGroup(w.group.id)).archived_at).toBe('');

		await archive(w.owner, w.group.id);
		expect((await fails(unarchive(w.member, w.group.id))).status).toBe(403);
		expect((await fails(unarchive(w.stranger, w.group.id))).status).toBe(404);
		expect((await getGroup(w.group.id)).archived_at).not.toBe('');
		expect(await activities(w.group.id, 'UNARCHIVE_GROUP')).toHaveLength(0);
	});

	it('is refused with 423 while the group is scheduled for deletion', async () => {
		const w = await world();
		const admin = await adminClient();
		await admin.collection('groups').update(w.group.id, { delete_at: '2030-01-01 00:00:00.000Z' });
		const failure = await fails(archive(w.owner, w.group.id));
		expect(failure.status).toBe(423);
		expect(failure.data.group.code).toBe('scheduledForDeletion');
	});

	it('cannot be set through the generic group API, by the owner either', async () => {
		const w = await world();
		await w.owner.pb
			.collection('groups')
			.update(w.group.id, { archived_at: '2030-01-01 00:00:00.000Z' })
			.catch(() => {});
		expect((await getGroup(w.group.id)).archived_at).toBe('');

		const created = await fails(
			w.owner.pb.collection('groups').create({
				name: 'Sneaky',
				currency: '€',
				owner: w.owner.user.id,
				members: [w.owner.user.id],
				archived_at: '2030-01-01 00:00:00.000Z'
			})
		);
		expect([400, 403]).toContain(created.status);
	});

	it('leaves the group open to everything: members still add expenses', async () => {
		const w = await world();
		await archive(w.owner, w.group.id);
		const payer = w.participantOf[w.member.user.id];
		const created = await w.member.pb.send<RecordModel>(`${base(w.group.id)}/expenses`, {
			method: 'POST',
			body: {
				expenseDate: '2026-09-01',
				title: 'Settling up',
				amount: 1000,
				paidBy: payer.id,
				paidFor: [{ participant: payer.id, shares: 100 }]
			}
		});
		expect(created.id).toBeTruthy();
	});

	it('is shown to the caller, and the balances route leaves the group out', async () => {
		const w = await world();
		const payer = w.participantOf[w.owner.user.id];
		await createExpense(w.group, payer, [{ participant: payer, amount: 500 }]);
		const before = await w.owner.pb.send<{ groups: { groupId: string }[] }>(
			'/api/bananasplit/balances/me',
			{}
		);
		expect(before.groups.map((g) => g.groupId)).toContain(w.group.id);

		await archive(w.owner, w.group.id);

		const after = await w.owner.pb.send<{ groups: { groupId: string }[] }>(
			'/api/bananasplit/balances/me',
			{}
		);
		expect(after.groups.map((g) => g.groupId)).not.toContain(w.group.id);
		const me = await w.owner.pb.send<{ groups: { id: string; archivedAt: string }[] }>(
			'/api/bananasplit/me',
			{}
		);
		expect(me.groups.find((g) => g.id === w.group.id)?.archivedAt).not.toBe('');
	});
});

describe('recurring expenses of an archived group', () => {
	it('the recurring job makes nothing while archived', async () => {
		const archived = await world();
		const control = await world();
		const mine = await withSeries(archived, '2020-01-01');
		await withSeries(control, '2020-01-01');
		await archive(archived.owner, archived.group.id);

		await runRecurringJob(control);

		expect(await expenseCount(archived.group.id)).toBe(1);
		const admin = await adminClient();
		expect((await admin.collection('recurring_series').getOne(mine.series.id)).next_date).toBe(
			'2020-01-01'
		);
	});

	it('unarchiving skips what came due meanwhile instead of making a backlog', async () => {
		const w = await world();
		const control = await world();
		const { series } = await withSeries(w, '2020-01-01');
		await withSeries(control, '2020-01-01');
		await archive(w.owner, w.group.id);

		await unarchive(w.owner, w.group.id);

		const admin = await adminClient();
		const today = new Date().toISOString().slice(0, 10);
		const next = (await admin.collection('recurring_series').getOne(series.id)).next_date;
		expect(next >= today).toBe(true);

		await runRecurringJob(control);
		expect(await expenseCount(w.group.id)).toBeLessThanOrEqual(2);
	});

	it('unarchiving ends a series whose end the skipped time passed (bananasplit#164)', async () => {
		const w = await world();
		const { series } = await withSeries(w, '2020-01-01');
		const admin = await adminClient();
		await admin.collection('recurring_series').update(series.id, { end_date: '2020-06-30' });
		await archive(w.owner, w.group.id);

		await unarchive(w.owner, w.group.id);

		expect(await admin.collection('recurring_series').getOne(series.id)).toMatchObject({
			status: 'ended',
			next_date: ''
		});
		const ended = await admin.collection('activities').getFullList({
			filter: admin.filter('series = {:s} && activity_type = "RECURRING_ENDED"', { s: series.id })
		});
		expect(ended).toMatchObject([{ user: '' }]);
	});
});
