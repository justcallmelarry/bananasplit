/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { nextRecurringDate } from '#lib/groups/recurrence.js';
import type { RecurrenceRule } from '#lib/types.js';
import { addGuest, createExpense, createGroup, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

const expensesUrl = (groupId: string) => `/api/bananasplit/groups/${groupId}/expenses`;
const seriesUrl = (groupId: string, seriesId: string, action: string) =>
	`/api/bananasplit/groups/${groupId}/series/${seriesId}/${action}`;

const pad = (n: number) => String(n).padStart(2, '0');
const dateString = (date: Date) =>
	`${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const daysAgo = (days: number) => dateString(new Date(Date.now() - days * 86_400_000));
const TODAY = daysAgo(0);

type Rule = Exclude<RecurrenceRule, 'NONE'>;

async function setup() {
	const alice = await createUser(undefined, { name: 'Alice' });
	const bob = await createUser(undefined, { name: 'Bob' });
	const { group, participantOf } = await createGroup(alice, [bob]);
	const pa = participantOf[alice.user.id];
	const pb = participantOf[bob.user.id];
	const carol = await addGuest(group, 'Carol');
	const body = (overrides: Record<string, unknown> = {}) => ({
		expenseDate: TODAY,
		title: 'Rent',
		amount: 1000,
		paidBy: pa.id,
		paidFor: [pa, pb, carol].map((p) => ({ participant: p.id, shares: 100 })),
		splitMode: 'EVENLY',
		...overrides
	});
	return { alice, bob, group, pa, pb, carol, body };
}

type World = Awaited<ReturnType<typeof setup>>;

function post(user: TestUser, groupId: string, body: Record<string, unknown>) {
	return user.pb.send<RecordModel>(expensesUrl(groupId), { method: 'POST', body });
}

function put(user: TestUser, groupId: string, id: string, body: Record<string, unknown>) {
	return user.pb.send<RecordModel>(`${expensesUrl(groupId)}/${id}`, { method: 'PUT', body });
}

function del(user: TestUser, groupId: string, id: string) {
	return user.pb.send(`${expensesUrl(groupId)}/${id}`, { method: 'DELETE' });
}

function act(user: TestUser, groupId: string, seriesId: string, action: string, body = {}) {
	return user.pb.send<RecordModel>(seriesUrl(groupId, seriesId, action), { method: 'POST', body });
}

/** Creates a recurring expense through the route and returns it with its series. */
async function recurring(w: World, rule: Rule, expenseDate: string, extra = {}) {
	const expense = await post(w.alice, w.group.id, {
		...w.body({ expenseDate, ...extra }),
		recurrence: { rule }
	});
	const admin = await adminClient();
	const series = await admin.collection('recurring_series').getOne(expense.series);
	return { expense, series };
}

async function seriesNow(id: string) {
	return (await adminClient()).collection('recurring_series').getOne(id);
}

async function expensesOf(seriesId: string) {
	const admin = await adminClient();
	return admin.collection('expenses').getFullList({
		filter: admin.filter('series = {:s}', { s: seriesId }),
		sort: 'expense_date,created'
	});
}

async function activities(groupId: string, type?: string) {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: type
			? admin.filter('group = {:g} && activity_type = {:t}', { g: groupId, t: type })
			: admin.filter('group = {:g}', { g: groupId }),
		sort: 'time,id'
	});
}

/**
 * Triggers the cron job `times` times at once and waits for it. The job runs in the background
 * and due series are handled oldest first, so a series that is due today and was created last is
 * the last one the run reaches: once it has produced its expense, the run is over.
 */
async function runCron(times = 1) {
	const admin = await adminClient();
	const owner = await createUser();
	const { group, participantOf } = await createGroup(owner);
	const payer = participantOf[owner.user.id];
	const { expense } = await createExpense(group, payer, [{ participant: payer, amount: 100 }], {
		expense_date: daysAgo(1)
	});
	const marker = await admin.collection('recurring_series').create({
		group: group.id,
		rule: 'DAILY',
		next_date: TODAY,
		status: 'active',
		last_expense: expense.id,
		occurrences: 1,
		rev: 1
	});

	await Promise.all(
		Array.from({ length: times }, () =>
			admin.send('/api/crons/materializeRecurring', { method: 'POST', requestKey: null })
		)
	);
	for (let attempt = 0; attempt < 100; attempt++) {
		if ((await expensesOf(marker.id)).length > 0) {
			await new Promise((resolve) => setTimeout(resolve, times > 1 ? 500 : 50));
			return;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error('the cron job did not finish');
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

describe('creating and editing the expense behind a series', () => {
	it('starts a series for a recurring expense', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'MONTHLY', '2026-01-31');

		expect(series).toMatchObject({
			group: w.group.id,
			rule: 'MONTHLY',
			anchor_day: 31,
			next_date: '2026-02-28',
			status: 'active',
			occurrences: 1,
			last_expense: expense.id,
			created_by: w.alice.user.id,
			ended_at: ''
		});
		expect(expense.recurrence_rule).toBe('MONTHLY');
		const [created] = await activities(w.group.id, 'RECURRING_CREATED');
		expect(created).toMatchObject({
			user: w.alice.user.id,
			participant: w.pa.id,
			expense: expense.id,
			series: series.id,
			data: 'Rent'
		});
	});

	it.each([
		['DAILY', '2026-03-10', '2026-03-11'],
		['WEEKLY', '2026-03-10', '2026-03-17'],
		['YEARLY', '2028-02-29', '2029-02-28']
	] as const)('schedules the next %s date', async (rule, date, next) => {
		const w = await setup();
		const { series } = await recurring(w, rule, date);
		expect(series.next_date).toBe(next);
		expect(series.anchor_day).toBe(rule === 'YEARLY' ? 29 : 0);
	});

	it('does not start a series without a rule', async () => {
		const w = await setup();
		const expense = await post(w.alice, w.group.id, w.body());
		expect(expense.series).toBe('');
		expect(await activities(w.group.id, 'RECURRING_CREATED')).toHaveLength(0);
	});

	it('turns an existing expense into a series when it gets a rule', async () => {
		const w = await setup();
		const expense = await post(w.alice, w.group.id, w.body({ expenseDate: '2026-05-05' }));
		const updated = await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: '2026-05-05', baseRev: undefined }),
			recurrence: { rule: 'WEEKLY' }
		});
		expect(updated.series).not.toBe('');
		expect(await seriesNow(updated.series)).toMatchObject({
			rule: 'WEEKLY',
			next_date: '2026-05-12',
			occurrences: 1
		});
	});

	it('ends the series when its latest occurrence loses the rule', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'MONTHLY', '2026-05-05');
		await put(w.bob, w.group.id, expense.id, w.body({ expenseDate: '2026-05-05' }));

		expect(await seriesNow(series.id)).toMatchObject({
			status: 'ended',
			next_date: '',
			ended_at: TODAY
		});
		const [ended] = await activities(w.group.id, 'RECURRING_ENDED');
		expect(ended).toMatchObject({ user: w.bob.user.id, series: series.id, expense: expense.id });
	});

	it('recalculates the next date when the latest occurrence changes rule or date', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'MONTHLY', '2026-05-31');
		expect(series.next_date).toBe('2026-06-30');

		await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: '2026-05-31' }),
			recurrence: { rule: 'WEEKLY' }
		});
		expect(await seriesNow(series.id)).toMatchObject({
			rule: 'WEEKLY',
			anchor_day: 0,
			next_date: '2026-06-07'
		});

		await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: '2026-05-15' }),
			recurrence: { rule: 'MONTHLY' }
		});
		expect(await seriesNow(series.id)).toMatchObject({
			rule: 'MONTHLY',
			anchor_day: 15,
			next_date: '2026-06-15'
		});
		expect(await activities(w.group.id, 'RECURRING_UPDATED')).toHaveLength(2);
	});

	it('leaves the series alone for an edit that keeps the rule and date', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'MONTHLY', '2026-05-31');
		await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: '2026-05-31', title: 'Rent May', amount: 1200 }),
			recurrence: { rule: 'MONTHLY' }
		});
		const after = await seriesNow(series.id);
		expect(after.next_date).toBe('2026-06-30');
		expect(after.rev).toBe(series.rev);
		expect(await activities(w.group.id, 'RECURRING_UPDATED')).toHaveLength(0);
	});

	it('does not touch the series when an older occurrence is edited', async () => {
		const w = await setup();
		const { expense: first, series } = await recurring(w, 'DAILY', daysAgo(3));
		await runCron();
		expect((await expensesOf(series.id)).length).toBeGreaterThan(2);
		const before = await seriesNow(series.id);

		await put(w.alice, w.group.id, first.id, w.body({ expenseDate: daysAgo(3), title: 'Old' }));
		const after = await seriesNow(series.id);
		expect(after.status).toBe('active');
		expect(after.rev).toBe(before.rev);
		expect(after.last_expense).toBe(before.last_expense);
	});

	it('copies what the latest occurrence says into future occurrences', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'DAILY', daysAgo(1));
		await put(w.alice, w.group.id, expense.id, {
			...w.body({
				expenseDate: daysAgo(1),
				title: 'Rent, new price',
				amount: 1500,
				paidFor: [
					{ participant: w.pa.id, shares: 200 },
					{ participant: w.pb.id, shares: 100 }
				],
				splitMode: 'BY_SHARES',
				notes: 'Raised'
			}),
			recurrence: { rule: 'DAILY' }
		});
		await runCron();

		const copy = (await expensesOf(series.id)).at(-1)!;
		expect(copy).toMatchObject({
			title: 'Rent, new price',
			amount: 1500,
			split_mode: 'BY_SHARES',
			notes: 'Raised',
			expense_date: TODAY
		});
	});

	it('starts a new series when an ended one gets a rule again', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'MONTHLY', '2026-05-05');
		await put(w.alice, w.group.id, expense.id, w.body({ expenseDate: '2026-05-05' }));
		const revived = await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: '2026-05-05' }),
			recurrence: { rule: 'DAILY' }
		});

		expect(revived.series).not.toBe(series.id);
		expect((await seriesNow(series.id)).status).toBe('ended');
		expect(await seriesNow(revived.series)).toMatchObject({ status: 'active', rule: 'DAILY' });
	});
});

describe('deleting occurrences', () => {
	it('makes the newest remaining occurrence the template when the latest is deleted', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(2));
		await runCron();
		const all = await expensesOf(series.id);
		const [first, second, latest] = [all[0], all[1], all.at(-1)!];
		expect(all).toHaveLength(3);

		await del(w.alice, w.group.id, latest.id);
		expect(await seriesNow(series.id)).toMatchObject({
			status: 'active',
			last_expense: second.id
		});
		await del(w.alice, w.group.id, first.id);
		expect((await seriesNow(series.id)).last_expense).toBe(second.id);
	});

	it('ends a series whose only occurrence is deleted, without deleting it', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'MONTHLY', '2026-05-05');
		await del(w.alice, w.group.id, expense.id);

		expect(await seriesNow(series.id)).toMatchObject({
			status: 'ended',
			last_expense: '',
			next_date: ''
		});
		const [ended] = await activities(w.group.id, 'RECURRING_ENDED');
		expect(ended).toMatchObject({ user: w.alice.user.id, series: series.id });
	});
});

describe('materializeRecurring', () => {
	it('is registered as a cron job', async () => {
		const admin = await adminClient();
		const crons = (await admin.send('/api/crons', { method: 'GET' })) as { id: string }[];
		expect(crons.map((cron) => cron.id)).toContain('materializeRecurring');
	});

	it('creates an expense for every period it missed, clamping to the end of the month', async () => {
		const w = await setup();
		const { expense: first, series } = await recurring(w, 'MONTHLY', '2026-01-31');
		await runCron();

		const all = await expensesOf(series.id);
		const dates = all.map((e) => e.expense_date);
		expect(dates.slice(0, 5)).toEqual([
			'2026-01-31',
			'2026-02-28',
			'2026-03-31',
			'2026-04-30',
			'2026-05-31'
		]);

		const expected = ['2026-01-31'];
		let anchorDate = '2026-01-31';
		for (;;) {
			const next = nextRecurringDate('MONTHLY', anchorDate, 31)!;
			if (next > TODAY) break;
			expected.push(next);
			anchorDate = next;
		}
		expect(dates).toEqual(expected);

		const after = await seriesNow(series.id);
		expect(after).toMatchObject({
			status: 'active',
			occurrences: expected.length,
			last_expense: all.at(-1)!.id,
			next_date: nextRecurringDate('MONTHLY', expected.at(-1)!, 31)
		});
		expect(all[0].id).toBe(first.id);
	});

	it('numbers each occurrence after the expenses before it and logs the number', async () => {
		const w = await setup();
		const { expense: first, series } = await recurring(w, 'DAILY', daysAgo(2));
		await runCron();

		const all = await expensesOf(series.id);
		expect(all.map((e) => e.number)).toEqual([first.number, first.number + 1, first.number + 2]);
		const logged = await activities(w.group.id, 'RECURRING_OCCURRENCE');
		expect(logged.map((a) => a.expense_number)).toEqual([first.number + 1, first.number + 2]);
	});

	it('makes independent expenses that copy the latest one with recomputed owed amounts', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(2), {
			amount: 1001,
			notes: 'Monthly',
			isReimbursement: false
		});
		await runCron();

		const admin = await adminClient();
		const all = await expensesOf(series.id);
		expect(all).toHaveLength(3);
		const template = all[0];
		for (const occurrence of all.slice(1)) {
			expect(occurrence).toMatchObject({
				group: w.group.id,
				title: 'Rent',
				category: template.category,
				amount: 1001,
				paid_by: w.pa.id,
				split_mode: 'EVENLY',
				notes: 'Monthly',
				recurrence_rule: 'DAILY',
				series: series.id,
				rev: 1
			});
			const rows = await admin.collection('expense_paid_for').getFullList({
				filter: admin.filter('expense = {:e}', { e: occurrence.id })
			});
			expect(rows.map((r) => r.participant).sort()).toEqual([w.pa.id, w.pb.id, w.carol.id].sort());
			expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1001);
		}
	});

	it('leaves participants deactivated since out of an evenly split occurrence (bananasplit#151)', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(1));
		const admin = await adminClient();
		await admin.collection('participants').update(w.carol.id, { inactive: true });
		await runCron();

		const occurrence = (await expensesOf(series.id)).at(-1)!;
		const rows = await admin.collection('expense_paid_for').getFullList({
			filter: admin.filter('expense = {:e}', { e: occurrence.id })
		});
		expect(rows.map((r) => r.participant).sort()).toEqual([w.pa.id, w.pb.id].sort());
		expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1000);
	});

	it('keeps fixed-amount splits as written when someone is deactivated', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(1), {
			splitMode: 'BY_AMOUNT',
			paidFor: [
				{ participant: w.pa.id, shares: 400 },
				{ participant: w.pb.id, shares: 300 },
				{ participant: w.carol.id, shares: 300 }
			]
		});
		const admin = await adminClient();
		await admin.collection('participants').update(w.carol.id, { inactive: true });
		await runCron();

		const occurrence = (await expensesOf(series.id)).at(-1)!;
		const rows = await admin.collection('expense_paid_for').getFullList({
			filter: admin.filter('expense = {:e}', { e: occurrence.id })
		});
		expect(rows.map((r) => r.participant).sort()).toEqual([w.pa.id, w.pb.id, w.carol.id].sort());
		expect(rows.reduce((sum, r) => sum + r.amount, 0)).toBe(1000);
	});

	it('does not copy documents', async () => {
		const w = await setup();
		const form = new FormData();
		form.append('group', w.group.id);
		form.append('file', tinyPng(), 'receipt.png');
		form.append('width', '1');
		form.append('height', '1');
		const doc = await w.alice.pb.collection('expense_documents').create(form);
		const { series } = await recurring(w, 'DAILY', daysAgo(1), { documents: [doc.id] });
		await runCron();

		const admin = await adminClient();
		const [first, second] = await expensesOf(series.id);
		const docs = (id: string) =>
			admin.collection('expense_documents').getFullList({
				filter: admin.filter('expense = {:e}', { e: id })
			});
		expect(await docs(first.id)).toHaveLength(1);
		expect(await docs(second.id)).toHaveLength(0);
	});

	it('creates nothing twice when the job runs more than once, even at the same time', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(4));
		await runCron(3);
		await runCron();

		const dates = (await expensesOf(series.id)).map((e) => e.expense_date);
		expect(dates).toEqual([4, 3, 2, 1, 0].map(daysAgo));
		expect((await seriesNow(series.id)).occurrences).toBe(5);
		expect(await activities(w.group.id, 'RECURRING_OCCURRENCE')).toHaveLength(4);
	});

	it('does nothing for a series that is not due yet', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'MONTHLY', TODAY);
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(1);
		expect((await seriesNow(series.id)).next_date).toBe(nextRecurringDate('MONTHLY', TODAY));
	});

	it('logs every occurrence as automatic, linked to its expense', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(2));
		await runCron();

		const occurrences = await activities(w.group.id, 'RECURRING_OCCURRENCE');
		const created = (await expensesOf(series.id)).slice(1);
		expect(occurrences).toHaveLength(2);
		expect(occurrences.map((a) => a.expense).sort()).toEqual(created.map((e) => e.id).sort());
		for (const row of occurrences) {
			expect(row).toMatchObject({ user: '', participant: '', series: series.id, data: 'Rent' });
		}
	});

	it('leaves paused and ended series alone, and groups that are being deleted', async () => {
		const w = await setup();
		const paused = (await recurring(w, 'DAILY', daysAgo(3))).series;
		const ended = (await recurring(w, 'DAILY', daysAgo(3))).series;
		await act(w.alice, w.group.id, paused.id, 'pause');
		await act(w.alice, w.group.id, ended.id, 'stop');

		const other = await setup();
		const doomed = (await recurring(other, 'DAILY', daysAgo(3))).series;
		const admin = await adminClient();
		await admin.collection('groups').update(other.group.id, {
			delete_at: new Date(Date.now() + 86_400_000).toISOString().replace('T', ' ')
		});
		await runCron();

		expect(await expensesOf(paused.id)).toHaveLength(1);
		expect(await expensesOf(ended.id)).toHaveLength(1);
		expect(await expensesOf(doomed.id)).toHaveLength(1);
		expect((await seriesNow(doomed.id)).next_date).toBe(doomed.next_date);
	});

	it('works through a long backlog over several runs', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(150));
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(101);
		await runCron();

		const all = await expensesOf(series.id);
		expect(all).toHaveLength(151);
		expect(new Set(all.map((e) => e.expense_date)).size).toBe(151);
		expect((await seriesNow(series.id)).next_date).toBe(nextRecurringDate('DAILY', TODAY));
	});
});

describe('pause, resume and stop', () => {
	it('pausing keeps the series from producing expenses and clears its next date', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'DAILY', daysAgo(2));
		const paused = await act(w.bob, w.group.id, series.id, 'pause');

		expect(paused).toMatchObject({ status: 'paused', next_date: '' });
		expect(paused.rev).toBeGreaterThan(series.rev);
		const [row] = await activities(w.group.id, 'RECURRING_PAUSED');
		expect(row).toMatchObject({
			user: w.bob.user.id,
			series: series.id,
			expense: expense.id,
			data: 'Rent'
		});
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(1);
	});

	it('resume skips the missed periods by default', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'WEEKLY', daysAgo(20));
		await act(w.alice, w.group.id, series.id, 'pause');
		const resumed = await act(w.alice, w.group.id, series.id, 'resume');

		expect(resumed.status).toBe('active');
		expect(resumed.next_date >= TODAY).toBe(true);
		expect(resumed.next_date <= daysAgo(-6)).toBe(true);
		await runCron();
		expect((await expensesOf(series.id)).map((e) => e.expense_date)).toEqual(
			resumed.next_date === TODAY ? [daysAgo(20), TODAY] : [daysAgo(20)]
		);
		expect(await activities(w.group.id, 'RECURRING_RESUMED')).toHaveLength(1);
	});

	it('resume with skipMissed false lets the cron catch up on what was missed', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(3));
		await act(w.alice, w.group.id, series.id, 'pause');
		const resumed = await act(w.alice, w.group.id, series.id, 'resume', { skipMissed: false });

		expect(resumed.next_date).toBe(daysAgo(2));
		await runCron();
		expect((await expensesOf(series.id)).map((e) => e.expense_date)).toEqual(
			[3, 2, 1, 0].map(daysAgo)
		);
	});

	it('pausing and resuming twice changes nothing the second time', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(2));
		await act(w.alice, w.group.id, series.id, 'pause');
		const once = await seriesNow(series.id);
		await act(w.alice, w.group.id, series.id, 'pause');
		expect((await seriesNow(series.id)).rev).toBe(once.rev);

		await act(w.alice, w.group.id, series.id, 'resume');
		const resumed = await seriesNow(series.id);
		await act(w.alice, w.group.id, series.id, 'resume');
		expect((await seriesNow(series.id)).rev).toBe(resumed.rev);
		expect(await activities(w.group.id, 'RECURRING_PAUSED')).toHaveLength(1);
		expect(await activities(w.group.id, 'RECURRING_RESUMED')).toHaveLength(1);
	});

	it('stops a series for good', async () => {
		const w = await setup();
		const { expense, series } = await recurring(w, 'DAILY', daysAgo(2));
		const stopped = await act(w.alice, w.group.id, series.id, 'stop');

		expect(stopped).toMatchObject({ status: 'ended', next_date: '', ended_at: TODAY });
		const [row] = await activities(w.group.id, 'RECURRING_ENDED');
		expect(row).toMatchObject({ series: series.id, expense: expense.id, user: w.alice.user.id });

		expect((await failure(act(w.alice, w.group.id, series.id, 'resume'))).status).toBe(409);
		expect((await failure(act(w.alice, w.group.id, series.id, 'pause'))).status).toBe(409);
		expect((await act(w.alice, w.group.id, series.id, 'stop')).status).toBe('ended');
		expect(await activities(w.group.id, 'RECURRING_ENDED')).toHaveLength(1);
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(1);
	});

	it('can stop a paused series', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(2));
		await act(w.alice, w.group.id, series.id, 'pause');
		expect((await act(w.alice, w.group.id, series.id, 'stop')).status).toBe('ended');
	});

	it('rejects a skipMissed that is not a boolean', async () => {
		const w = await setup();
		const { series } = await recurring(w, 'DAILY', daysAgo(2));
		await act(w.alice, w.group.id, series.id, 'pause');
		const err = await failure(act(w.alice, w.group.id, series.id, 'resume', { skipMissed: 'no' }));
		expect(err.status).toBe(400);
		expect(err.response.data.skipMissed.code).toBe('invalid');
		expect((await seriesNow(series.id)).status).toBe('paused');
	});

	it('is a 404 for a series that is not in the group', async () => {
		const w = await setup();
		const other = await setup();
		const { series } = await recurring(other, 'DAILY', daysAgo(2));
		expect((await failure(act(w.alice, w.group.id, series.id, 'pause'))).status).toBe(404);
		expect((await failure(act(w.alice, w.group.id, 'doesnotexist00', 'stop'))).status).toBe(404);
		expect((await seriesNow(series.id)).status).toBe('active');
	});
});

describe('an end date for a series (bananasplit#164)', () => {
	async function until(w: World, rule: Rule, expenseDate: string, endDate: unknown) {
		const expense = await post(w.alice, w.group.id, {
			...w.body({ expenseDate }),
			recurrence: { rule, endDate }
		});
		return { expense, series: await seriesNow(expense.series) };
	}

	it('stores the end date, and none by default or for null and empty', async () => {
		const w = await setup();
		expect((await until(w, 'WEEKLY', TODAY, '2099-12-31')).series.end_date).toBe('2099-12-31');
		expect((await until(w, 'WEEKLY', TODAY, null)).series.end_date).toBe('');
		expect((await until(w, 'WEEKLY', TODAY, '')).series.end_date).toBe('');
		expect((await recurring(w, 'DAILY', TODAY)).series.end_date).toBe('');
	});

	it('refuses an end date before the next occurrence, one that is not a date, and other types', async () => {
		const w = await setup();
		const code = async (endDate: unknown) =>
			(await failure(until(w, 'MONTHLY', '2026-01-31', endDate))).response.data[
				'recurrence.endDate'
			]?.code;
		expect(await code('2026-02-27')).toBe('endBeforeNext');
		expect(await code('soon')).toBe('invalidDate');
		expect(await code(5)).toBe('invalid');
		expect(await code({ on: '2099-01-01' })).toBe('invalid');
		expect((await until(w, 'MONTHLY', '2026-01-31', '2026-02-28')).series.end_date).toBe(
			'2026-02-28'
		);
	});

	it('makes none after the end date, which may itself have one, then ends the series by itself', async () => {
		const w = await setup();
		const { series } = await until(w, 'DAILY', daysAgo(5), daysAgo(3));
		await runCron();
		expect((await expensesOf(series.id)).map((e) => e.expense_date)).toEqual([
			daysAgo(5),
			daysAgo(4),
			daysAgo(3)
		]);
		const ended = await seriesNow(series.id);
		expect(ended).toMatchObject({
			status: 'ended',
			next_date: '',
			occurrences: 3,
			ended_at: TODAY
		});
		const [entry] = await activities(w.group.id, 'RECURRING_ENDED');
		expect(entry).toMatchObject({ user: '', participant: '', series: series.id });
		expect(entry.expense).toBe(ended.last_expense);
	});

	it('ends on the run that makes the last occurrence, not a run later', async () => {
		const w = await setup();
		const { series } = await until(w, 'DAILY', daysAgo(1), TODAY);
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(2);
		expect((await seriesNow(series.id)).status).toBe('ended');
	});

	it('keeps going while the end date is ahead', async () => {
		const w = await setup();
		const { series } = await until(w, 'DAILY', daysAgo(2), '2099-01-01');
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(3);
		expect(await seriesNow(series.id)).toMatchObject({ status: 'active' });
	});

	it('changes, keeps or clears the end date from the latest occurrence', async () => {
		const w = await setup();
		const { expense, series } = await until(w, 'WEEKLY', TODAY, '2099-01-31');
		const edit = (recurrence: unknown) =>
			put(w.alice, w.group.id, expense.id, { ...w.body(), recurrence });

		await edit({ rule: 'WEEKLY' });
		expect((await seriesNow(series.id)).end_date).toBe('2099-01-31');
		expect(await activities(w.group.id, 'RECURRING_UPDATED')).toHaveLength(0);

		await edit({ rule: 'WEEKLY', endDate: '2099-06-30' });
		expect((await seriesNow(series.id)).end_date).toBe('2099-06-30');
		expect(await activities(w.group.id, 'RECURRING_UPDATED')).toHaveLength(1);

		await edit({ rule: 'WEEKLY', endDate: null });
		expect(await seriesNow(series.id)).toMatchObject({ end_date: '', status: 'active' });
	});

	it('does not let an older occurrence change the end date', async () => {
		const w = await setup();
		const { expense, series } = await until(w, 'DAILY', daysAgo(1), '2099-01-01');
		await runCron();
		await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: daysAgo(1) }),
			recurrence: { rule: 'DAILY', endDate: TODAY }
		});
		expect(await seriesNow(series.id)).toMatchObject({ end_date: '2099-01-01', status: 'active' });
	});

	it('ends the series at once, by whoever edited it, when a date change leaves nothing before the end', async () => {
		const w = await setup();
		const { expense, series } = await until(w, 'WEEKLY', TODAY, '2099-01-31');
		await put(w.alice, w.group.id, expense.id, {
			...w.body({ expenseDate: '2099-01-30' }),
			recurrence: { rule: 'WEEKLY' }
		});
		expect(await seriesNow(series.id)).toMatchObject({ status: 'ended', end_date: '2099-01-31' });
		const [entry] = await activities(w.group.id, 'RECURRING_ENDED');
		expect(entry).toMatchObject({ user: w.alice.user.id, participant: w.pa.id });
	});

	it('back-fills after a resume only up to the end date', async () => {
		const w = await setup();
		const { series } = await until(w, 'DAILY', daysAgo(10), daysAgo(7));
		await act(w.alice, w.group.id, series.id, 'pause');
		await act(w.alice, w.group.id, series.id, 'resume', { skipMissed: false });
		await runCron();
		expect(await expensesOf(series.id)).toHaveLength(4);
		expect((await seriesNow(series.id)).status).toBe('ended');
	});

	it('ends instead of resuming when skipping would land past the end date', async () => {
		const w = await setup();
		const { series } = await until(w, 'WEEKLY', daysAgo(10), daysAgo(1));
		await act(w.alice, w.group.id, series.id, 'pause');
		const resumed = await act(w.alice, w.group.id, series.id, 'resume');
		expect(resumed).toMatchObject({ status: 'ended', next_date: '' });
		expect(await activities(w.group.id, 'RECURRING_RESUMED')).toHaveLength(0);
		expect(await activities(w.group.id, 'RECURRING_ENDED')).toHaveLength(1);
	});
});
