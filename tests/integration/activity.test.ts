/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { PocketBaseRemote } from '../../src/lib/repo/pb-remote.js';
import { addGuest, createGroup, type TestUser } from './fixtures.js';
import { adminClient, createUser, sql, USER_PASSWORD } from './harness.js';

const base = (groupId: string) => `/api/bananasplit/groups/${groupId}`;
const post = (user: TestUser, path: string, body?: Record<string, unknown>) =>
	user.pb.send<RecordModel>(path, { method: 'POST', body });

async function logOf(groupId: string): Promise<RecordModel[]> {
	const admin = await adminClient();
	return admin.collection('activities').getFullList({
		filter: admin.filter('group = {:g}', { g: groupId }),
		sort: 'time,id'
	});
}

/** Runs `action` and returns the rows it wrote. */
async function written(groupId: string, action: () => Promise<unknown>): Promise<RecordModel[]> {
	const before = new Set((await logOf(groupId)).map((row) => row.id));
	await action();
	return (await logOf(groupId)).filter((row) => !before.has(row.id));
}

async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const member = await createUser(undefined, { name: 'Mia' });
	const { group, participantOf } = await createGroup(owner, [member], { name: 'Trip' });
	const gus = await addGuest(group, 'Gus');
	const olive = participantOf[owner.user.id];
	const mia = participantOf[member.user.id];
	const expenseBody = (overrides: Record<string, unknown> = {}) => ({
		expenseDate: '2026-02-03',
		title: 'Dinner',
		amount: 3000,
		paidBy: olive.id,
		paidFor: [olive, mia, gus].map((p) => ({ participant: p.id, shares: 100 })),
		splitMode: 'EVENLY',
		...overrides
	});
	return { owner, member, group, olive, mia, gus, expenseBody };
}

describe('every mutating route logs exactly one activity', () => {
	it('expenses, recurring series and the group itself', async () => {
		const s = await setup();
		const expensesUrl = `${base(s.group.id)}/expenses`;

		const [created] = await written(s.group.id, async () => {
			await post(s.member, expensesUrl, s.expenseBody());
		}).then((rows) => {
			expect(rows.map((row) => row.activity_type)).toEqual(['CREATE_EXPENSE']);
			return rows;
		});
		expect(created).toMatchObject({
			user: s.member.user.id,
			participant: s.mia.id,
			expense: expect.any(String),
			data: 'Dinner'
		});

		const updated = await written(s.group.id, () =>
			s.owner.pb.send(`${expensesUrl}/${created.expense}`, {
				method: 'PUT',
				body: s.expenseBody({ title: 'Dinner out' })
			})
		);
		expect(updated).toHaveLength(1);
		expect(updated[0]).toMatchObject({
			activity_type: 'UPDATE_EXPENSE',
			user: s.owner.user.id,
			participant: s.olive.id,
			expense: created.expense,
			data: 'Dinner out'
		});

		const deleted = await written(s.group.id, () =>
			s.owner.pb.send(`${expensesUrl}/${created.expense}`, { method: 'DELETE' })
		);
		expect(deleted).toHaveLength(1);
		expect(deleted[0]).toMatchObject({
			activity_type: 'DELETE_EXPENSE',
			expense: created.expense,
			data: 'Dinner out'
		});
		const history = await logOf(s.group.id);
		expect(history.filter((row) => row.expense === created.expense)).toHaveLength(3);

		const recurring = await written(s.group.id, () =>
			post(s.owner, expensesUrl, {
				...s.expenseBody({ title: 'Rent' }),
				recurrence: { rule: 'MONTHLY' }
			})
		);
		expect(recurring.map((row) => row.activity_type).sort()).toEqual([
			'CREATE_EXPENSE',
			'RECURRING_CREATED'
		]);
		const seriesId = recurring.find((row) => row.activity_type === 'RECURRING_CREATED')!.series;
		for (const [action, type] of [
			['pause', 'RECURRING_PAUSED'],
			['resume', 'RECURRING_RESUMED'],
			['stop', 'RECURRING_ENDED']
		] as const) {
			const rows = await written(s.group.id, () =>
				post(s.member, `${base(s.group.id)}/series/${seriesId}/${action}`)
			);
			expect(rows.map((row) => row.activity_type)).toEqual([type]);
			expect(rows[0]).toMatchObject({ series: seriesId, participant: s.mia.id, data: 'Rent' });
		}

		const edited = await written(s.group.id, () =>
			s.owner.pb.send(base(s.group.id), {
				method: 'PUT',
				body: {
					name: 'Trip 2',
					information: '',
					currency: '€',
					currencyCode: 'EUR',
					participants: [s.olive, s.mia, s.gus].map((p) => ({ id: p.id, name: p.name }))
				}
			})
		);
		expect(edited.map((row) => row.activity_type)).toEqual(['UPDATE_GROUP']);
	});

	it('joining, leaving, removing and handing over ownership', async () => {
		const s = await setup();
		const joiner = await createUser(undefined, { name: 'Jo' });

		const joined = await written(s.group.id, () =>
			post(joiner, `/api/bananasplit/invite/${s.group.invite_key}/join`, {
				participantId: s.gus.id
			})
		);
		expect(joined).toHaveLength(1);
		expect(joined[0]).toMatchObject({
			activity_type: 'MEMBER_JOINED',
			user: joiner.user.id,
			participant: s.gus.id
		});

		const again = await written(s.group.id, () =>
			post(joiner, `/api/bananasplit/invite/${s.group.invite_key}/join`, {})
		);
		expect(again).toEqual([]);

		const handed = await written(s.group.id, () =>
			post(s.owner, `${base(s.group.id)}/transfer-ownership`, { userId: s.member.user.id })
		);
		expect(handed).toHaveLength(1);
		expect(handed[0]).toMatchObject({
			activity_type: 'OWNERSHIP_TRANSFERRED',
			user: s.owner.user.id,
			participant: s.olive.id,
			data: 'Mia'
		});

		const removed = await written(s.group.id, () =>
			post(s.member, `${base(s.group.id)}/members/${joiner.user.id}/remove`)
		);
		expect(removed).toHaveLength(1);
		expect(removed[0]).toMatchObject({
			activity_type: 'MEMBER_REMOVED',
			user: s.member.user.id,
			participant: s.mia.id,
			data: 'Gus'
		});

		const left = await written(s.group.id, () => post(s.owner, `${base(s.group.id)}/leave`));
		expect(left).toHaveLength(1);
		expect(left[0]).toMatchObject({
			activity_type: 'MEMBER_LEFT',
			user: s.owner.user.id,
			participant: s.olive.id,
			data: ''
		});
	});

	it('linking, unlinking and a new invite link', async () => {
		const s = await setup();
		const link = (user: TestUser, participantId: string, body?: Record<string, unknown>) =>
			post(user, `${base(s.group.id)}/participants/${participantId}/link`, body);
		const unlink = (user: TestUser, participantId: string) =>
			post(user, `${base(s.group.id)}/participants/${participantId}/unlink`);

		const freed = await written(s.group.id, () => unlink(s.owner, s.mia.id));
		expect(freed).toHaveLength(1);
		expect(freed[0]).toMatchObject({
			activity_type: 'PARTICIPANT_UNLINKED',
			user: s.owner.user.id,
			participant: s.olive.id,
			data: 'Mia'
		});

		const placed = await written(s.group.id, () =>
			link(s.owner, s.gus.id, { userId: s.member.user.id })
		);
		expect(placed).toHaveLength(1);
		expect(placed[0]).toMatchObject({
			activity_type: 'PARTICIPANT_LINKED',
			user: s.owner.user.id,
			participant: s.olive.id,
			data: 'Gus'
		});

		const own = await written(s.group.id, () => unlink(s.member, s.gus.id));
		expect(own).toHaveLength(1);
		expect(own[0]).toMatchObject({
			activity_type: 'PARTICIPANT_UNLINKED',
			user: s.member.user.id,
			participant: s.gus.id,
			actor_name: 'Gus',
			data: 'Gus'
		});

		const claimed = await written(s.group.id, () => link(s.member, s.mia.id));
		expect(claimed).toHaveLength(1);
		expect(claimed[0]).toMatchObject({
			activity_type: 'PARTICIPANT_LINKED',
			user: s.member.user.id,
			participant: s.mia.id,
			actor_name: 'Mia',
			data: 'Mia'
		});

		const renewed = await written(s.group.id, () =>
			post(s.owner, `${base(s.group.id)}/invite/regenerate`)
		);
		expect(renewed).toHaveLength(1);
		expect(renewed[0]).toMatchObject({
			activity_type: 'INVITE_REGENERATED',
			user: s.owner.user.id,
			participant: s.olive.id,
			data: ''
		});
	});

	it('rejected requests log nothing', async () => {
		const s = await setup();
		const stranger = await createUser();
		const rows = await written(s.group.id, async () => {
			for (const attempt of [
				() => post(s.member, `${base(s.group.id)}/members/${s.owner.user.id}/remove`),
				() =>
					post(s.member, `${base(s.group.id)}/transfer-ownership`, { userId: s.member.user.id }),
				() => post(s.owner, `${base(s.group.id)}/leave`),
				() => post(s.member, `${base(s.group.id)}/invite/regenerate`),
				() => post(s.member, `${base(s.group.id)}/participants/${s.olive.id}/unlink`),
				() => post(s.member, `${base(s.group.id)}/participants/${s.mia.id}/link`),
				() => post(stranger, `${base(s.group.id)}/invite/regenerate`),
				() => post(stranger, `${base(s.group.id)}/leave`),
				() => post(stranger, `${base(s.group.id)}/expenses`, s.expenseBody())
			]) {
				await attempt().then(
					() => {
						throw new Error('expected a rejection');
					},
					(err) => expect(err).toBeInstanceOf(ClientResponseError)
				);
			}
		});
		expect(rows).toEqual([]);
	});

	it('deleting an account logs the leave and the handover of a group it owned', async () => {
		const s = await setup();
		await s.owner.pb.send('/api/bananasplit/account', {
			method: 'DELETE',
			body: { password: USER_PASSWORD }
		});
		const rows = await logOf(s.group.id);
		expect(rows.map((row) => row.activity_type).sort()).toEqual([
			'MEMBER_LEFT',
			'OWNERSHIP_TRANSFERRED'
		]);
		for (const row of rows) expect(row.participant).toBe(s.olive.id);
		expect(rows.find((row) => row.activity_type === 'OWNERSHIP_TRANSFERRED')!.data).toBe('Mia');
	});
});

describe('the actor of an entry (bananasplit#76)', () => {
	it('keeps the name on the row after the participant is deleted', async () => {
		const s = await setup();
		const created = await post(s.member, `${base(s.group.id)}/expenses`, s.expenseBody());
		await s.owner.pb.send(`${base(s.group.id)}/expenses/${created.id}`, { method: 'DELETE' });
		await post(s.owner, `${base(s.group.id)}/members/${s.member.user.id}/remove`);

		const [before] = await logOf(s.group.id).then((rows) =>
			rows.filter((row) => row.activity_type === 'CREATE_EXPENSE')
		);
		expect(before).toMatchObject({ participant: s.mia.id, actor_name: 'Mia' });

		await s.owner.pb.send(base(s.group.id), {
			method: 'PUT',
			body: {
				name: 'Trip',
				information: '',
				currency: '€',
				currencyCode: 'EUR',
				participants: [s.olive, s.gus].map((p) => ({ id: p.id, name: p.name }))
			}
		});

		const rows = await logOf(s.group.id);
		const hers = rows.filter((row) => row.activity_type === 'CREATE_EXPENSE');
		expect(hers).toHaveLength(1);
		expect(hers[0]).toMatchObject({ participant: '', actor_name: 'Mia' });
		const removal = rows.find((row) => row.activity_type === 'MEMBER_REMOVED')!;
		expect(removal).toMatchObject({ participant: s.olive.id, actor_name: 'Olive' });
	});

	it('names a system action nobody', async () => {
		const s = await setup();
		await post(s.owner, `${base(s.group.id)}/expenses`, {
			...s.expenseBody({ title: 'Rent', expenseDate: '2020-01-01' }),
			recurrence: { rule: 'MONTHLY' }
		});
		const admin = await adminClient();
		await admin.crons.run('materializeRecurring');
		const automatic = (await logOf(s.group.id)).filter(
			(row) => row.activity_type === 'RECURRING_OCCURRENCE'
		);
		expect(automatic.length).toBeGreaterThan(0);
		for (const row of automatic) expect(row).toMatchObject({ user: '', actor_name: '' });
	});
});

describe('the log itself', () => {
	it('is readable by members only and cannot be written by anyone through the API', async () => {
		const s = await setup();
		await post(s.owner, `${base(s.group.id)}/expenses`, s.expenseBody());
		const stranger = await createUser();

		const seen = await s.member.pb.collection('activities').getFullList({
			filter: s.member.pb.filter('group = {:g}', { g: s.group.id })
		});
		expect(seen).toHaveLength(1);
		const hidden = await stranger.pb.collection('activities').getFullList({
			filter: stranger.pb.filter('group = {:g}', { g: s.group.id })
		});
		expect(hidden).toEqual([]);

		const row = seen[0];
		await expect(
			s.owner.pb.collection('activities').create({
				group: s.group.id,
				activity_type: 'CREATE_EXPENSE'
			})
		).rejects.toBeInstanceOf(ClientResponseError);
		await expect(
			s.owner.pb.collection('activities').update(row.id, { data: 'x' })
		).rejects.toBeInstanceOf(ClientResponseError);
		await expect(s.owner.pb.collection('activities').delete(row.id)).rejects.toBeInstanceOf(
			ClientResponseError
		);
	});
});

describe('older pages of the log (bananasplit#74)', () => {
	async function pagesOf(user: TestUser, groupId: string, limit: number) {
		const remote = new PocketBaseRemote(user.pb);
		const [newest] = await remote.loadActivities(groupId);
		const seen = [newest];
		for (;;) {
			const page = await remote.loadActivitiesBefore(
				groupId,
				{ time: seen.at(-1)!.time, id: seen.at(-1)!.id },
				limit
			);
			seen.push(...page);
			if (page.length < limit) return seen;
		}
	}

	it('walks the whole log newest first, once each, in pages', async () => {
		const s = await setup();
		for (let i = 0; i < 6; i++)
			await post(s.owner, `${base(s.group.id)}/expenses`, s.expenseBody({ title: `E${i}` }));
		const all = await new PocketBaseRemote(s.owner.pb).loadActivities(s.group.id);
		expect(all.length).toBeGreaterThanOrEqual(6);

		const walked = await pagesOf(s.owner, s.group.id, 2);
		expect(walked.map((a) => a.id)).toEqual(all.map((a) => a.id));
	});

	it('does not skip or repeat entries that share a timestamp', async () => {
		const s = await setup();
		const admin = await adminClient();
		const time = '2026-01-02 03:04:05.000Z';
		for (let i = 0; i < 7; i++) {
			await admin.collection('activities').create({
				group: s.group.id,
				activity_type: 'UPDATE_GROUP',
				data: `same ${i}`
			});
		}
		sql('UPDATE activities SET time = ? WHERE data LIKE ?', time, 'same %');
		const all = await new PocketBaseRemote(s.owner.pb).loadActivities(s.group.id);
		const walked = await pagesOf(s.owner, s.group.id, 3);
		expect(walked.map((a) => a.id)).toEqual(all.map((a) => a.id));
		expect(new Set(walked.map((a) => a.id)).size).toBe(walked.length);
		expect(walked.filter((a) => a.time.startsWith('2026-01-02'))).toHaveLength(7);
	});

	it('shows a group only to its members', async () => {
		const s = await setup();
		const stranger = await createUser();
		const remote = new PocketBaseRemote(stranger.pb);
		expect(
			await remote.loadActivitiesBefore(s.group.id, { time: '2999-01-01 00:00:00.000Z', id: 'z' })
		).toEqual([]);
	});
});
