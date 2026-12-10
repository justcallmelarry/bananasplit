/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createExpense, createGroup, type TestUser } from './fixtures.js';
import { adminClient, client, createUser } from './harness.js';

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

const base = (groupId: string) => `/api/bananasplit/groups/${groupId}`;
const post = (user: TestUser, path: string, body?: Record<string, unknown>) =>
	user.pb.send(path, { method: 'POST', body });

const leave = (user: TestUser, groupId: string) => post(user, `${base(groupId)}/leave`);
const remove = (user: TestUser, groupId: string, userId: string) =>
	post(user, `${base(groupId)}/members/${userId}/remove`);
const transfer = (user: TestUser, groupId: string, body: Record<string, unknown>) =>
	post(user, `${base(groupId)}/transfer-ownership`, body);
const link = (
	user: TestUser,
	groupId: string,
	participantId: string,
	body?: Record<string, unknown>
) => post(user, `${base(groupId)}/participants/${participantId}/link`, body);
const unlink = (user: TestUser, groupId: string, participantId: string) =>
	post(user, `${base(groupId)}/participants/${participantId}/unlink`);

const getGroup = async (id: string) => (await adminClient()).collection('groups').getOne(id);
const getParticipant = async (id: string) =>
	(await adminClient()).collection('participants').getOne(id);

/** Paid minus owed per participant, from the stored amounts, like the balances library. */
async function balances(groupId: string): Promise<Record<string, number>> {
	const admin = await adminClient();
	const result: Record<string, number> = {};
	const expenses = await admin
		.collection('expenses')
		.getFullList({ filter: admin.filter('group = {:g}', { g: groupId }) });
	for (const expense of expenses) {
		result[expense.paid_by] = (result[expense.paid_by] ?? 0) + expense.amount;
	}
	const rows = await admin
		.collection('expense_paid_for')
		.getFullList({ filter: admin.filter('expense.group = {:g}', { g: groupId }) });
	for (const row of rows) result[row.participant] = (result[row.participant] ?? 0) - row.amount;
	return result;
}

/** Olive owns "Trip" with members Mia and Max; guest Gus; one shared expense. */
async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const mia = await createUser(undefined, { name: 'Mia' });
	const max = await createUser(undefined, { name: 'Max' });
	const { group, participantOf } = await createGroup(owner, [mia, max], { name: 'Trip' });
	const gus = await addGuest(group, 'Gus');
	const pOlive = participantOf[owner.user.id];
	const pMia = participantOf[mia.user.id];
	const pMax = participantOf[max.user.id];
	await createExpense(group, pMia, [
		{ participant: pOlive, amount: 400 },
		{ participant: pMia, amount: 300 },
		{ participant: pMax, amount: 200 },
		{ participant: gus, amount: 100 }
	]);
	return { owner, mia, max, group, gus, pOlive, pMia, pMax };
}

describe('POST /groups/{groupId}/leave', () => {
	it('removes the member, turns their participant into a guest and keeps the balances', async () => {
		const { mia, group, pMia } = await setup();
		const before = await balances(group.id);

		await leave(mia, group.id);

		expect((await getGroup(group.id)).members).not.toContain(mia.user.id);
		const participant = await getParticipant(pMia.id);
		expect(participant).toMatchObject({ name: 'Mia', user: '' });
		expect(await balances(group.id)).toEqual(before);
		const admin = await adminClient();
		expect(await admin.collection('expenses').getFullList()).toHaveLength(1);
	});

	it('takes read access away at once and tells the sync routes', async () => {
		const { mia, group } = await setup();
		await leave(mia, group.id);

		await expect(mia.pb.collection('groups').getOne(group.id)).rejects.toMatchObject({
			status: 404
		});
		expect(await mia.pb.collection('participants').getFullList()).toEqual([]);
		expect(await mia.pb.collection('expenses').getFullList()).toEqual([]);

		const feed = await fails(mia.pb.send(`${base(group.id)}/changes`, { method: 'GET' }));
		expect(feed.status).toBe(403);
		const sync = await mia.pb.send<{ groups: unknown[]; removedGroups: { id: string }[] }>(
			'/api/bananasplit/sync/groups',
			{ method: 'GET' }
		);
		expect(sync.groups).toEqual([]);
		expect(sync.removedGroups.map((g) => g.id)).toEqual([group.id]);
	});

	it('lets the others see the change through the feed', async () => {
		const { owner, mia, group, pMia } = await setup();
		await leave(mia, group.id);
		const feed = await owner.pb.send<{
			group: { members: string[] } | null;
			participants: { id: string; user: string }[];
		}>(`${base(group.id)}/changes`, { method: 'GET' });
		expect(feed.group?.members).not.toContain(mia.user.id);
		expect(feed.participants.find((p) => p.id === pMia.id)?.user).toBe('');
	});

	it('lets a former member come back and claim their old participant', async () => {
		const { mia, group, pMia } = await setup();
		await leave(mia, group.id);
		const joined = await mia.pb.send<{ participantId: string; alreadyMember: boolean }>(
			`/api/bananasplit/invite/${group.invite_key}/join`,
			{ method: 'POST', body: { participantId: pMia.id } }
		);
		expect(joined).toMatchObject({ participantId: pMia.id, alreadyMember: false });
		expect((await getParticipant(pMia.id)).user).toBe(mia.user.id);
	});

	it('refuses the owner: transfer first, or (alone) the group would need deleting', async () => {
		const { owner, group } = await setup();
		const failure = await fails(leave(owner, group.id));
		expect(failure.status).toBe(409);
		expect(codes(failure)).toEqual({ owner: 'ownerMustTransfer' });

		const solo = await createUser();
		const { group: soloGroup } = await createGroup(solo);
		const alone = await fails(leave(solo, soloGroup.id));
		expect(alone.status).toBe(409);
		expect(codes(alone)).toEqual({ owner: 'soleOwner' });
		expect((await getGroup(soloGroup.id)).members).toEqual([solo.user.id]);
	});

	it('lets the former owner leave after handing the group over', async () => {
		const { owner, mia, group, pOlive } = await setup();
		await transfer(owner, group.id, { userId: mia.user.id });
		await leave(owner, group.id);
		const stored = await getGroup(group.id);
		expect(stored.owner).toBe(mia.user.id);
		expect(stored.members).not.toContain(owner.user.id);
		expect((await getParticipant(pOlive.id)).user).toBe('');
	});

	it('is a 404 for outsiders and for someone who already left, 401 anonymous, 403 unverified', async () => {
		const { mia, group } = await setup();
		const stranger = await createUser();
		expect((await fails(leave(stranger, group.id))).status).toBe(404);
		await leave(mia, group.id);
		expect((await fails(leave(mia, group.id))).status).toBe(404);
		expect((await fails(client().send(`${base(group.id)}/leave`, { method: 'POST' }))).status).toBe(
			401
		);
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(leave(unverified, group.id))).status).toBe(403);
	});
});

describe('POST /groups/{groupId}/members/{userId}/remove', () => {
	it('removes another member the same way as leaving', async () => {
		const { owner, max, group, pMax } = await setup();
		const before = await balances(group.id);
		await remove(owner, group.id, max.user.id);

		expect((await getGroup(group.id)).members).not.toContain(max.user.id);
		expect((await getParticipant(pMax.id)).user).toBe('');
		expect(await balances(group.id)).toEqual(before);
		await expect(max.pb.collection('groups').getOne(group.id)).rejects.toMatchObject({
			status: 404
		});
	});

	it('is for the owner only', async () => {
		const { mia, max, group } = await setup();
		expect((await fails(remove(mia, group.id, max.user.id))).status).toBe(403);
		expect((await getGroup(group.id)).members).toContain(max.user.id);
	});

	it('does not remove the owner, outsiders or unknown users', async () => {
		const { owner, group } = await setup();
		const stranger = await createUser();
		const self = await fails(remove(owner, group.id, owner.user.id));
		expect(self.status).toBe(409);
		expect(codes(self)).toEqual({ userId: 'ownerCannotBeRemoved' });
		expect((await fails(remove(owner, group.id, stranger.user.id))).status).toBe(404);
		expect((await fails(remove(owner, group.id, 'doesnotexist123'))).status).toBe(404);
		expect((await fails(remove(stranger, group.id, owner.user.id))).status).toBe(404);
	});
});

describe('POST /groups/{groupId}/transfer-ownership', () => {
	it('makes another member the owner, who can then do owner things', async () => {
		const { owner, mia, group } = await setup();
		await transfer(owner, group.id, { userId: mia.user.id });
		expect((await getGroup(group.id)).owner).toBe(mia.user.id);

		await mia.pb.send(`${base(group.id)}/invite/regenerate`, { method: 'POST' });
		const old = await fails(
			owner.pb.send(`${base(group.id)}/invite/regenerate`, { method: 'POST' })
		);
		expect(old.status).toBe(403);
		expect((await getGroup(group.id)).members).toContain(owner.user.id);
	});

	it('is for the owner only', async () => {
		const { mia, max, group } = await setup();
		expect((await fails(transfer(mia, group.id, { userId: max.user.id }))).status).toBe(403);
		expect((await getGroup(group.id)).owner).not.toBe(max.user.id);
	});

	it('needs another member as target', async () => {
		const { owner, group } = await setup();
		const stranger = await createUser();
		const outsider = await fails(transfer(owner, group.id, { userId: stranger.user.id }));
		expect(outsider.status).toBe(400);
		expect(codes(outsider)).toEqual({ userId: 'notMember' });
		expect(codes(await fails(transfer(owner, group.id, { userId: owner.user.id })))).toEqual({
			userId: 'alreadyOwner'
		});
		expect(codes(await fails(transfer(owner, group.id, {})))).toEqual({ userId: 'invalid' });
		expect(codes(await fails(transfer(owner, group.id, { userId: 5 })))).toEqual({
			userId: 'invalid'
		});
		expect((await getGroup(group.id)).owner).toBe(owner.user.id);
	});

	it('answers 404 to outsiders', async () => {
		const { owner, group } = await setup();
		const stranger = await createUser();
		expect((await fails(transfer(stranger, group.id, { userId: owner.user.id }))).status).toBe(404);
	});
});

describe('participant link and unlink', () => {
	it('lets a member without a participant link themselves to a guest', async () => {
		const { mia, group, gus, pMia } = await setup();
		await unlink(mia, group.id, pMia.id);
		await link(mia, group.id, gus.id);
		expect((await getParticipant(gus.id)).user).toBe(mia.user.id);
		expect((await getParticipant(pMia.id)).user).toBe('');
		expect((await getGroup(group.id)).members).toContain(mia.user.id);
	});

	it('lets the owner link another member', async () => {
		const { owner, mia, group, gus, pMia } = await setup();
		await unlink(owner, group.id, pMia.id);
		await link(owner, group.id, gus.id, { userId: mia.user.id });
		expect((await getParticipant(gus.id)).user).toBe(mia.user.id);
	});

	it('does not let a member link someone else', async () => {
		const { mia, max, group, gus, pMax } = await setup();
		const admin = await adminClient();
		await admin.collection('participants').update(pMax.id, { user: '' });
		const failure = await fails(link(mia, group.id, gus.id, { userId: max.user.id }));
		expect(failure.status).toBe(403);
		expect((await getParticipant(gus.id)).user).toBe('');
	});

	it('refuses a taken participant, a member who already has one and a non-member', async () => {
		const { owner, mia, group, gus, pOlive, pMia } = await setup();
		const taken = await fails(link(mia, group.id, pOlive.id));
		expect(taken.status).toBe(409);
		const hasOne = await fails(link(mia, group.id, gus.id));
		expect(hasOne.status).toBe(409);
		expect(codes(hasOne)).toEqual({ userId: 'userHasParticipant' });

		const stranger = await createUser();
		await unlink(owner, group.id, pMia.id);
		const outsider = await fails(link(owner, group.id, pMia.id, { userId: stranger.user.id }));
		expect(outsider.status).toBe(400);
		expect(codes(outsider)).toEqual({ userId: 'notMember' });
		expect((await getParticipant(pMia.id)).user).toBe('');
	});

	it('keeps to this group’s participants', async () => {
		const { mia, group, pMia } = await setup();
		const other = await createUser();
		const foreign = await createGroup(other, [], { name: 'Elsewhere' });
		const foreignParticipant = foreign.participantOf[other.user.id];
		await unlink(mia, group.id, pMia.id);
		expect((await fails(link(mia, group.id, foreignParticipant.id))).status).toBe(404);
		expect((await fails(unlink(mia, group.id, foreignParticipant.id))).status).toBe(404);
		expect((await getParticipant(foreignParticipant.id)).user).toBe(other.user.id);
	});

	it('unlinks for oneself and, for the owner, for anyone', async () => {
		const { owner, mia, max, group, pMia, pMax } = await setup();
		await unlink(mia, group.id, pMia.id);
		expect((await getParticipant(pMia.id)).user).toBe('');
		await unlink(owner, group.id, pMax.id);
		expect((await getParticipant(pMax.id)).user).toBe('');
		const stored = await getGroup(group.id);
		expect(stored.members).toEqual(expect.arrayContaining([mia.user.id, max.user.id]));
	});

	it('does not let a member unlink someone else, or unlink twice', async () => {
		const { mia, group, pMax, pMia } = await setup();
		expect((await fails(unlink(mia, group.id, pMax.id))).status).toBe(403);
		await unlink(mia, group.id, pMia.id);
		const again = await fails(unlink(mia, group.id, pMia.id));
		expect(again.status).toBe(409);
		expect(codes(again)).toEqual({ participant: 'notLinked' });
	});

	it('is invisible to outsiders and closed to anonymous callers', async () => {
		const { group, gus } = await setup();
		const stranger = await createUser();
		expect((await fails(link(stranger, group.id, gus.id))).status).toBe(404);
		expect(
			(
				await fails(
					client().send(`${base(group.id)}/participants/${gus.id}/unlink`, { method: 'POST' })
				)
			).status
		).toBe(401);
	});

	it('rejects a malformed userId', async () => {
		const { owner, group, gus } = await setup();
		const failure = await fails(link(owner, group.id, gus.id, { userId: 7 }));
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual({ userId: 'invalid' });
	});
});

describe('participants are never deleted by member changes', () => {
	it('keeps every participant and expense through leave, remove and unlink', async () => {
		const { owner, mia, max, group, pOlive } = await setup();
		const admin = await adminClient();
		const inGroup = (collection: string, field: string) =>
			admin
				.collection(collection)
				.getFullList({ filter: admin.filter(`${field} = {:g}`, { g: group.id }) });
		const count = async (collection: string) =>
			(await inGroup(collection, collection === 'expense_paid_for' ? 'expense.group' : 'group'))
				.length;
		const participantsBefore = await count('participants');
		const rowsBefore = await count('expense_paid_for');

		await leave(mia, group.id);
		await remove(owner, group.id, max.user.id);
		await unlink(owner, group.id, pOlive.id);

		expect(await count('participants')).toBe(participantsBefore);
		expect(await count('expense_paid_for')).toBe(rowsBefore);
		expect(await count('expenses')).toBe(1);
		const participants: RecordModel[] = await inGroup('participants', 'group');
		expect(participants.every((p) => p.user === '')).toBe(true);
	});
});
