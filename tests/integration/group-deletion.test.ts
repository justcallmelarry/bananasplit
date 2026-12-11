/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { createExpense, createGroup, type TestGroup, type TestUser } from './fixtures.js';
import { adminClient, createUser, pbUrl, restartPocketBase, sql } from './harness.js';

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

const DAY = 24 * 60 * 60 * 1000;
const dateValue = (ms: number) => new Date(ms).toISOString().replace('T', ' ');
const parse = (value: string) => Date.parse(value.replace(' ', 'T'));

const base = (id: string) => `/api/bananasplit/groups/${id}`;
const schedule = (user: TestUser, id: string) =>
	user.pb.send(`${base(id)}/delete`, { method: 'POST' }) as Promise<{ deleteAt: string }>;
const restore = (user: TestUser, id: string) =>
	user.pb.send(`${base(id)}/restore`, { method: 'POST' });

const getGroup = async (id: string) => (await adminClient()).collection('groups').getOne(id);
const groupExists = async (id: string) =>
	(await adminClient())
		.collection('groups')
		.getOne(id)
		.then(
			() => true,
			() => false
		);

async function activities(groupId: string, type: string) {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: admin.filter('group = {:g} && activity_type = {:t}', { g: groupId, t: type })
	});
}

async function world() {
	const [owner, member] = [await createUser(), await createUser()];
	const made = await createGroup(owner, [member]);
	return { owner, member, ...made };
}

const expenseBody = (w: Awaited<ReturnType<typeof world>>, overrides = {}) => ({
	expenseDate: '2026-09-01',
	title: 'Lunch',
	amount: 1000,
	paidBy: w.participantOf[w.owner.user.id].id,
	paidFor: [w.owner, w.member].map((u) => ({
		participant: w.participantOf[u.user.id].id,
		shares: 100
	})),
	splitMode: 'EVENLY',
	...overrides
});

async function runPurge() {
	const admin = await adminClient();
	await admin.send('/api/crons/purgeDeletedGroups', { method: 'POST', requestKey: null });
}

async function until(check: () => Promise<boolean>, what: string) {
	for (let attempt = 0; attempt < 100; attempt++) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`timed out waiting for ${what}`);
}

async function expireNow(group: RecordModel, msAgo = 1000) {
	const admin = await adminClient();
	await admin.collection('groups').update(group.id, { delete_at: dateValue(Date.now() - msAgo) });
}

describe('scheduling and restoring', () => {
	it('is a registered cron job', async () => {
		await restartPocketBase({ ENABLE_GROUP_DELETION: '1' });
		const admin = await adminClient();
		const crons = (await admin.send('/api/crons', { method: 'GET' })) as { id: string }[];
		expect(crons.map((cron) => cron.id)).toContain('purgeDeletedGroups');
	});

	it('the owner schedules a deletion 30 days ahead and it is logged once', async () => {
		const w = await world();
		const before = Date.now();
		const { deleteAt } = await schedule(w.owner, w.group.id);
		expect(Math.abs(parse(deleteAt) - (before + 30 * DAY))).toBeLessThan(60_000);
		expect((await getGroup(w.group.id)).delete_at).toBe(deleteAt);

		const rows = await activities(w.group.id, 'SCHEDULE_GROUP_DELETION');
		expect(rows).toHaveLength(1);
		expect(rows[0].user).toBe(w.owner.user.id);
		expect(rows[0].participant).toBe(w.participantOf[w.owner.user.id].id);

		expect((await schedule(w.owner, w.group.id)).deleteAt).toBe(deleteAt);
		expect(await activities(w.group.id, 'SCHEDULE_GROUP_DELETION')).toHaveLength(1);
	});

	it('only the owner may schedule or restore; outsiders get the usual 404', async () => {
		const w = await world();
		const outsider = await createUser();
		expect((await fails(schedule(w.member, w.group.id))).status).toBe(403);
		expect((await fails(schedule(outsider, w.group.id))).status).toBe(404);
		expect((await getGroup(w.group.id)).delete_at).toBe('');

		await schedule(w.owner, w.group.id);
		expect((await fails(restore(w.member, w.group.id))).status).toBe(403);
		expect((await fails(restore(outsider, w.group.id))).status).toBe(404);
		expect((await getGroup(w.group.id)).delete_at).not.toBe('');
	});

	it('restores before the date and logs it; restoring an unscheduled group changes nothing', async () => {
		const w = await world();
		await schedule(w.owner, w.group.id);
		await restore(w.owner, w.group.id);
		expect((await getGroup(w.group.id)).delete_at).toBe('');
		expect(await activities(w.group.id, 'RESTORE_GROUP')).toHaveLength(1);

		await restore(w.owner, w.group.id);
		expect(await activities(w.group.id, 'RESTORE_GROUP')).toHaveLength(1);
	});

	it('refuses a restore after the date, even though the purge has not run', async () => {
		const w = await world();
		await schedule(w.owner, w.group.id);
		await expireNow(w.group);
		const failure = await fails(restore(w.owner, w.group.id));
		expect(failure.status).toBe(409);
		expect(failure.data.group.code).toBe('expired');
		expect((await getGroup(w.group.id)).delete_at).not.toBe('');
	});

	it('turns the invite link away with 410 while scheduled', async () => {
		const w = await world();
		await schedule(w.owner, w.group.id);
		const joiner = await createUser();
		const failure = await fails(
			joiner.pb.send(`/api/bananasplit/invite/${w.group.invite_key}`, {})
		);
		expect(failure.status).toBe(410);
	});
});

describe('a scheduled group is read-only', () => {
	async function scheduled() {
		const w = await world();
		const payer = w.participantOf[w.owner.user.id];
		const { expense } = await createExpense(w.group, payer, [{ participant: payer, amount: 500 }]);
		const admin = await adminClient();
		const series = await admin.collection('recurring_series').create({
			group: w.group.id,
			rule: 'DAILY',
			next_date: '2099-01-01',
			status: 'active',
			last_expense: expense.id,
			occurrences: 1,
			rev: 1
		});
		await schedule(w.owner, w.group.id);
		return { ...w, expense, series };
	}

	it('rejects every write with 423 and leaves reading alone', async () => {
		const w = await scheduled();
		const writes: [string, () => Promise<unknown>][] = [
			[
				'create expense',
				() =>
					w.member.pb.send(`${base(w.group.id)}/expenses`, { method: 'POST', body: expenseBody(w) })
			],
			[
				'update expense',
				() =>
					w.member.pb.send(`${base(w.group.id)}/expenses/${w.expense.id}`, {
						method: 'PUT',
						body: expenseBody(w)
					})
			],
			[
				'delete expense',
				() => w.member.pb.send(`${base(w.group.id)}/expenses/${w.expense.id}`, { method: 'DELETE' })
			],
			[
				'pause series',
				() =>
					w.member.pb.send(`${base(w.group.id)}/series/${w.series.id}/pause`, { method: 'POST' })
			],
			[
				'edit group',
				() =>
					w.owner.pb.send(base(w.group.id), {
						method: 'PUT',
						body: {
							name: 'Renamed',
							currency: '€',
							currencyCode: 'EUR',
							participants: Object.values(w.participantOf).map((p) => ({ id: p.id, name: p.name }))
						}
					})
			],
			[
				'new invite link',
				() => w.owner.pb.send(`${base(w.group.id)}/invite/regenerate`, { method: 'POST' })
			]
		];
		for (const [name, call] of writes) {
			const failure = await fails(call());
			expect(failure.status, name).toBe(423);
			expect(failure.data.group.code, name).toBe('scheduledForDeletion');
		}

		const generic = await fails(
			w.owner.pb.collection('groups').update(w.group.id, { name: 'Direct' })
		);
		expect([400, 404]).toContain(generic.status);

		expect((await getGroup(w.group.id)).name).toBe('Test group');
		expect(await w.member.pb.collection('groups').getOne(w.group.id)).toMatchObject({
			id: w.group.id
		});
		const list = await w.member.pb
			.collection('expenses')
			.getFullList({ filter: `group = "${w.group.id}"` });
		expect(list).toHaveLength(1);
	});

	it('works again once the owner restores it', async () => {
		const w = await scheduled();
		await restore(w.owner, w.group.id);
		const created = (await w.member.pb.send(`${base(w.group.id)}/expenses`, {
			method: 'POST',
			body: expenseBody(w)
		})) as { id: string };
		expect(created.id).toBeTruthy();
	});

	it('the recurring job makes nothing for a scheduled group', async () => {
		const w = await scheduled();
		const admin = await adminClient();
		await admin.collection('recurring_series').update(w.series.id, { next_date: '2020-01-01' });
		await admin.send('/api/crons/materializeRecurring', { method: 'POST', requestKey: null });
		await new Promise((resolve) => setTimeout(resolve, 500));
		const all = await admin
			.collection('expenses')
			.getFullList({ filter: admin.filter('group = {:g}', { g: w.group.id }) });
		expect(all).toHaveLength(1);
	});
});

describe('the purge job', () => {
	async function populated(
		owner: TestUser,
		member: TestUser
	): Promise<TestGroup & { expenseId: string }> {
		const made = await createGroup(owner, [member]);
		const payer = made.participantOf[owner.user.id];
		const { expense } = await createExpense(made.group, payer, [
			{ participant: payer, amount: 700 }
		]);
		const admin = await adminClient();
		await admin.collection('recurring_series').create({
			group: made.group.id,
			rule: 'DAILY',
			next_date: '2099-01-01',
			status: 'active',
			last_expense: expense.id,
			occurrences: 1,
			rev: 1
		});
		return { ...made, expenseId: expense.id };
	}

	it('removes groups past their date with everything in them and keeps the others', async () => {
		const owner = await createUser();
		const member = await createUser();
		const expired = await populated(owner, member);
		const waiting = await populated(owner, member);
		const untouched = await populated(owner, member);
		await schedule(owner, expired.group.id);
		await schedule(owner, waiting.group.id);
		await expireNow(expired.group);

		await runPurge();
		await until(async () => !(await groupExists(expired.group.id)), 'the purge');

		const admin = await adminClient();
		const left = async (collection: string, field = 'group') =>
			(
				await admin.collection(collection).getFullList({
					filter: admin.filter(`${field} = {:g}`, { g: expired.group.id })
				})
			).length;
		expect(await left('participants')).toBe(0);
		expect(await left('expenses')).toBe(0);
		expect(await left('recurring_series')).toBe(0);
		expect(await left('activities')).toBe(0);
		const tombstones = await admin
			.collection('tombstones')
			.getFullList({ filter: admin.filter('group = {:g}', { g: expired.group.id }) });
		expect(tombstones.map((t) => t.collection).sort()).toEqual(['members', 'members']);

		expect(await groupExists(waiting.group.id)).toBe(true);
		expect(await groupExists(untouched.group.id)).toBe(true);
		expect(await left('participants')).toBe(0);
		await expect(admin.collection('expenses').getOne(waiting.expenseId)).resolves.toBeTruthy();
	});

	it('one group that fails does not block the others, and is tried again next time', async () => {
		const owner = await createUser();
		const member = await createUser();
		const stuck = await populated(owner, member);
		const fine = await populated(owner, member);
		for (const w of [stuck, fine]) {
			await schedule(owner, w.group.id);
			await expireNow(w.group);
		}
		sql(
			`CREATE TRIGGER block_purge BEFORE DELETE ON groups WHEN OLD.id = '${stuck.group.id}' BEGIN SELECT RAISE(ABORT, 'blocked'); END`
		);

		await runPurge();
		await until(async () => !(await groupExists(fine.group.id)), 'the purge');
		expect(await groupExists(stuck.group.id)).toBe(true);
		expect((await getGroup(stuck.group.id)).delete_at).not.toBe('');

		sql('DROP TRIGGER block_purge');
		await runPurge();
		await until(async () => !(await groupExists(stuck.group.id)), 'the retry');
	});
});

describe('with the feature off', () => {
	it('refuses to schedule, but restores and purges what was already scheduled', async () => {
		await restartPocketBase({});
		const w = await world();
		const failure = await fails(schedule(w.owner, w.group.id));
		expect(failure.status).toBe(403);
		expect((await getGroup(w.group.id)).delete_at).toBe('');

		const admin = await adminClient();
		await admin
			.collection('groups')
			.update(w.group.id, { delete_at: dateValue(Date.now() + 5 * DAY) });
		await restore(w.owner, w.group.id);
		expect((await getGroup(w.group.id)).delete_at).toBe('');

		const old = await world();
		await admin
			.collection('groups')
			.update(old.group.id, { delete_at: dateValue(Date.now() - 1000) });
		await runPurge();
		await until(async () => !(await groupExists(old.group.id)), 'the purge');
	});
});

describe('the grace period', () => {
	const graceOf = async () => {
		const w = await world();
		const { deleteAt } = await schedule(w.owner, w.group.id);
		return Math.round((parse(deleteAt) - Date.now()) / DAY);
	};
	const configured = async () =>
		(
			(await (await fetch(`${pbUrl()}/api/bananasplit/config`)).json()) as {
				groupDeletionGraceDays: number;
			}
		).groupDeletionGraceDays;

	it('follows GROUP_DELETION_GRACE_DAYS and is told to the app', async () => {
		await restartPocketBase({ ENABLE_GROUP_DELETION: '1', GROUP_DELETION_GRACE_DAYS: '7' });
		expect(await graceOf()).toBe(7);
		expect(await configured()).toBe(7);
	});

	it('falls back to 30 days for anything that is not a whole number from 1 to 3650', async () => {
		for (const value of ['0', '-3', '1.5', 'soon', '4000', '']) {
			await restartPocketBase({ ENABLE_GROUP_DELETION: '1', GROUP_DELETION_GRACE_DAYS: value });
			expect(await configured(), value).toBe(30);
		}
		expect(await graceOf()).toBe(30);
	});
});
