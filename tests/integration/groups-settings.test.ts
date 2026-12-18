/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createExpense, createGroup, type TestUser } from './fixtures.js';
import { adminClient, client, createUser } from './harness.js';
import { GROUP_PARTICIPANTS } from '../../src/lib/rules.js';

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

const edit = (user: TestUser, groupId: string, body: Record<string, unknown>) =>
	user.pb.send<{ id: string }>(`/api/bananasplit/groups/${groupId}`, { method: 'PUT', body });

const regenerate = (user: TestUser, groupId: string) =>
	user.pb.send<{ inviteKey: string }>(`/api/bananasplit/groups/${groupId}/invite/regenerate`, {
		method: 'POST'
	});

async function participantsOf(groupId: string): Promise<RecordModel[]> {
	const admin = await adminClient();
	return admin
		.collection('participants')
		.getFullList({ filter: admin.filter('group = {:g}', { g: groupId }), sort: 'created,name' });
}

const namesOf = async (groupId: string) =>
	(await participantsOf(groupId)).map((p) => p.name).sort();

/** Olive owns "Trip" with member Mia; guests Gus and Ann. */
async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const member = await createUser(undefined, { name: 'Mia' });
	const { group, participantOf } = await createGroup(owner, [member], { name: 'Trip' });
	const gus = await addGuest(group, 'Gus');
	const ann = await addGuest(group, 'Ann');
	const olive = participantOf[owner.user.id];
	const mia = participantOf[member.user.id];
	const body = (overrides: Record<string, unknown> = {}) => ({
		name: 'Trip',
		information: '',
		currency: '€',
		currencyCode: 'EUR',
		...overrides
	});
	return { owner, member, group, olive, mia, gus, ann, body };
}

describe('PUT /api/bananasplit/groups/{groupId}', () => {
	it('updates the group fields and keeps who is linked', async () => {
		const { owner, group, body, olive } = await setup();
		await edit(
			owner,
			group.id,
			body({ name: 'Summer trip', information: 'Flights Friday', currency: 'kr', currencyCode: '' })
		);

		const stored = await owner.pb.collection('groups').getOne(group.id);
		expect(stored).toMatchObject({
			name: 'Summer trip',
			information: 'Flights Friday',
			currency: 'kr',
			currency_code: '',
			owner: owner.user.id,
			invite_key: group.invite_key
		});
		expect(stored.members).toEqual(group.members);
		expect(stored.rev).toBe(group.rev + 1);
		const linked = (await participantsOf(group.id)).filter((p) => p.user);
		expect(linked.map((p) => p.id)).toContain(olive.id);
		expect(linked).toHaveLength(2);
	});

	it('lets any member edit, not just the owner', async () => {
		const { member, group, body } = await setup();
		await edit(member, group.id, body({ name: 'Renamed by Mia' }));
		const admin = await adminClient();
		expect((await admin.collection('groups').getOne(group.id)).name).toBe('Renamed by Mia');
	});

	it('does not touch the participants, whatever the body lists', async () => {
		const { owner, group, body } = await setup();
		await edit(owner, group.id, body({ participants: [{ name: 'Only Me' }] }));
		expect(await namesOf(group.id)).toEqual(['Ann', 'Gus', 'Mia', 'Olive']);
	});

	it('logs exactly one UPDATE_GROUP activity by the acting participant', async () => {
		const { member, group, body, mia } = await setup();
		await edit(member, group.id, body({ name: 'Logged' }));
		const admin = await adminClient();
		const activities = await admin
			.collection('activities')
			.getFullList({ filter: admin.filter('group = {:g}', { g: group.id }) });
		expect(activities).toHaveLength(1);
		expect(activities[0]).toMatchObject({
			activity_type: 'UPDATE_GROUP',
			user: member.user.id,
			participant: mia.id,
			data: 'Logged'
		});
	});

	it('is invisible to non-members and refused to anonymous and unverified callers', async () => {
		const { group, body } = await setup();
		const stranger = await createUser();
		expect((await fails(edit(stranger, group.id, body()))).status).toBe(404);
		expect(
			(
				await fails(
					client().send(`/api/bananasplit/groups/${group.id}`, { method: 'PUT', body: body() })
				)
			).status
		).toBe(401);
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(edit(unverified, group.id, body()))).status).toBe(403);
		expect((await fails(edit(stranger, 'doesnotexist123', body()))).status).toBe(404);
	});

	it('validates the body before changing anything', async () => {
		const { owner, group, body } = await setup();
		const failure = await fails(edit(owner, group.id, body({ name: 'x', currency: '' })));
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual({ name: 'min2', currency: 'min1' });
	});

	it('cannot rewrite the owner, members or invite key through the body', async () => {
		const { owner, member, group, body } = await setup();
		const stranger = await createUser();
		await edit(
			owner,
			group.id,
			body({
				owner: stranger.user.id,
				members: [stranger.user.id],
				invite_key: 'a'.repeat(32),
				delete_at: '2030-01-01 00:00:00.000Z'
			})
		);
		const stored = await (await adminClient()).collection('groups').getOne(group.id);
		expect(stored.owner).toBe(owner.user.id);
		expect(stored.members.sort()).toEqual([owner.user.id, member.user.id].sort());
		expect(stored.invite_key).toBe(group.invite_key);
		expect(stored.delete_at).toBe('');
	});
});

const participantPath = (groupId: string, participantId = '') =>
	`/api/bananasplit/groups/${groupId}/participants${participantId ? `/${participantId}` : ''}`;

const addParticipant = (user: TestUser, groupId: string, name: unknown) =>
	user.pb.send<{ id: string }>(participantPath(groupId), { method: 'POST', body: { name } });

const renameParticipant = (user: TestUser, groupId: string, id: string, name: unknown) =>
	user.pb.send(participantPath(groupId, id), { method: 'PATCH', body: { name } });

const removeParticipant = (user: TestUser, groupId: string, id: string) =>
	user.pb.send(participantPath(groupId, id), { method: 'DELETE' });

const setParticipantActive = (
	user: TestUser,
	groupId: string,
	id: string,
	action: 'activate' | 'deactivate'
) => user.pb.send(`${participantPath(groupId, id)}/${action}`, { method: 'POST' });

async function inactiveOf(participantId: string): Promise<boolean> {
	const admin = await adminClient();
	return (await admin.collection('participants').getOne(participantId)).inactive;
}

async function activitiesOf(groupId: string) {
	const admin = await adminClient();
	return admin
		.collection('activities')
		.getFullList({ filter: admin.filter('group = {:g}', { g: groupId }), sort: 'time' });
}

describe('participants, one request each (bananasplit#105)', () => {
	it('adds a guest, for any member, and logs it', async () => {
		const { member, group, mia } = await setup();
		const { id } = await addParticipant(member, group.id, '  Zed ');
		const added = (await participantsOf(group.id)).find((p) => p.id === id);
		expect(added).toMatchObject({ name: 'Zed', user: '' });
		const [activity] = await activitiesOf(group.id);
		expect(activity).toMatchObject({
			activity_type: 'UPDATE_GROUP',
			user: member.user.id,
			participant: mia.id,
			data: 'Trip'
		});
	});

	it('refuses a name someone has, in any case, and a group that is full', async () => {
		const { owner, group } = await setup();
		for (const name of ['Gus', 'gus', 'OLIVE']) {
			const failure = await fails(addParticipant(owner, group.id, name));
			expect(failure.status).toBe(400);
			expect(codes(failure)).toEqual({ name: 'duplicateParticipantName' });
		}
		const admin = await adminClient();
		const participants = admin.collection('participants');
		for (let i = 0; i < GROUP_PARTICIPANTS.max - 4; i++) {
			await participants.create({ group: group.id, name: `Filler ${i}` });
		}
		const full = await fails(addParticipant(owner, group.id, 'One too many'));
		expect(codes(full)).toEqual({ name: 'groupFull' });
	});

	it('validates the name', async () => {
		const { owner, group } = await setup();
		expect(codes(await fails(addParticipant(owner, group.id, 'x')))).toEqual({ name: 'min2' });
		expect(codes(await fails(addParticipant(owner, group.id, 7)))).toEqual({ name: 'invalid' });
		expect(await participantsOf(group.id)).toHaveLength(4);
	});

	it('renames one participant and leaves the others, and who is linked, alone', async () => {
		const { owner, group, mia, gus } = await setup();
		await renameParticipant(owner, group.id, gus.id, 'Gustav');
		await renameParticipant(owner, group.id, mia.id, 'Mia B');
		const after = await participantsOf(group.id);
		expect(after.map((p) => p.name).sort()).toEqual(['Ann', 'Gustav', 'Mia B', 'Olive']);
		expect(after.find((p) => p.id === mia.id)?.user).toBe(mia.user);
		expect(await activitiesOf(group.id)).toHaveLength(2);
	});

	it('allows a rename that only changes case and refuses another participant’s name', async () => {
		const { owner, group, gus, ann } = await setup();
		await renameParticipant(owner, group.id, gus.id, 'GUS');
		expect((await participantsOf(group.id)).find((p) => p.id === gus.id)?.name).toBe('GUS');

		const failure = await fails(renameParticipant(owner, group.id, gus.id, 'ann'));
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual({ name: 'duplicateParticipantName' });
		expect((await participantsOf(group.id)).find((p) => p.id === ann.id)?.name).toBe('Ann');
	});

	it('renaming to the same name changes and logs nothing', async () => {
		const { owner, group, gus } = await setup();
		await renameParticipant(owner, group.id, gus.id, 'Gus');
		expect(await activitiesOf(group.id)).toHaveLength(0);
	});

	it('removes an unused guest', async () => {
		const { owner, group, ann } = await setup();
		await removeParticipant(owner, group.id, ann.id);
		expect(await namesOf(group.id)).toEqual(['Gus', 'Mia', 'Olive']);
		expect(await activitiesOf(group.id)).toHaveLength(1);
	});

	it('refuses to remove a participant with expenses, as payer or payee (409)', async () => {
		const { owner, group, olive, gus, ann } = await setup();
		await createExpense(group, olive, [
			{ participant: olive, amount: 500 },
			{ participant: gus, amount: 500 }
		]);
		await createExpense(group, ann, [{ participant: olive, amount: 700 }]);

		for (const target of [gus, ann]) {
			const failure = await fails(removeParticipant(owner, group.id, target.id));
			expect(failure.status).toBe(409);
			expect(codes(failure)).toEqual({ participants: 'participantInUse' });
		}
		expect(await participantsOf(group.id)).toHaveLength(4);
		expect(await activitiesOf(group.id)).toHaveLength(0);
	});

	it('refuses to remove a participant linked to an account (409)', async () => {
		const { owner, group, mia } = await setup();
		const failure = await fails(removeParticipant(owner, group.id, mia.id));
		expect(failure.status).toBe(409);
		expect(codes(failure)).toEqual({ participants: 'participantLinked' });
	});

	it('answers 404 for a participant that is gone or belongs to another group', async () => {
		const { owner, group, gus } = await setup();
		const other = await createUser();
		const foreign = await createGroup(other, []);
		const foreignParticipant = foreign.participantOf[other.user.id];
		const admin = await adminClient();
		await admin.collection('participants').delete(gus.id);

		for (const id of [gus.id, foreignParticipant.id, 'doesnotexist123']) {
			expect((await fails(renameParticipant(owner, group.id, id, 'Hijacked'))).status).toBe(404);
			expect((await fails(removeParticipant(owner, group.id, id))).status).toBe(404);
		}
		const untouched = await admin.collection('participants').getOne(foreignParticipant.id);
		expect(untouched.name).toBe(foreignParticipant.name);
	});

	it('two people editing at once do not overwrite each other', async () => {
		const { owner, member, group, gus } = await setup();
		await Promise.all([
			addParticipant(owner, group.id, 'Zed'),
			addParticipant(member, group.id, 'Yan'),
			renameParticipant(owner, group.id, gus.id, 'Gustav')
		]);
		expect(await namesOf(group.id)).toEqual(['Ann', 'Gustav', 'Mia', 'Olive', 'Yan', 'Zed']);
	});

	it('is invisible to non-members and refused to anonymous and unverified callers', async () => {
		const { group, gus } = await setup();
		const stranger = await createUser();
		expect((await fails(addParticipant(stranger, group.id, 'Zed'))).status).toBe(404);
		expect((await fails(renameParticipant(stranger, group.id, gus.id, 'Zed'))).status).toBe(404);
		expect((await fails(removeParticipant(stranger, group.id, gus.id))).status).toBe(404);
		expect(
			(
				await fails(
					client().send(participantPath(group.id), { method: 'POST', body: { name: 'Zed' } })
				)
			).status
		).toBe(401);
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(addParticipant(unverified, group.id, 'Zed'))).status).toBe(403);
	});

	it('is refused while the group is scheduled for deletion (423)', async () => {
		const { owner, group, gus } = await setup();
		const admin = await adminClient();
		await admin.collection('groups').update(group.id, { delete_at: '2099-01-01 00:00:00.000Z' });
		expect((await fails(addParticipant(owner, group.id, 'Zed'))).status).toBe(423);
		expect((await fails(renameParticipant(owner, group.id, gus.id, 'Zed'))).status).toBe(423);
		expect((await fails(removeParticipant(owner, group.id, gus.id))).status).toBe(423);
	});
});

describe('deactivating participants (bananasplit#151)', () => {
	it('deactivates and reactivates a guest, for any member, keeping their expenses', async () => {
		const { owner, member, group, olive, gus } = await setup();
		await createExpense(group, olive, [
			{ participant: olive, amount: 500 },
			{ participant: gus, amount: 500 }
		]);
		expect(await inactiveOf(gus.id)).toBe(false);

		await setParticipantActive(member, group.id, gus.id, 'deactivate');
		expect(await inactiveOf(gus.id)).toBe(true);
		await setParticipantActive(owner, group.id, gus.id, 'activate');
		expect(await inactiveOf(gus.id)).toBe(false);

		const admin = await adminClient();
		const rows = await admin.collection('expense_paid_for').getFullList({
			filter: admin.filter('participant = {:p}', { p: gus.id })
		});
		expect(rows).toHaveLength(1);
		expect(await activitiesOf(group.id)).toHaveLength(2);
	});

	it('bumps the participant revision so devices pick the change up', async () => {
		const { owner, group, gus } = await setup();
		const admin = await adminClient();
		const before = (await admin.collection('participants').getOne(gus.id)).rev;
		await setParticipantActive(owner, group.id, gus.id, 'deactivate');
		expect((await admin.collection('participants').getOne(gus.id)).rev).toBe(before + 1);
	});

	it('changes and logs nothing when the state is already the one asked for', async () => {
		const { owner, group, gus } = await setup();
		await setParticipantActive(owner, group.id, gus.id, 'activate');
		await setParticipantActive(owner, group.id, gus.id, 'deactivate');
		await setParticipantActive(owner, group.id, gus.id, 'deactivate');
		expect(await activitiesOf(group.id)).toHaveLength(1);
	});

	it('refuses to deactivate a participant linked to an account (409)', async () => {
		const { owner, group, mia } = await setup();
		const failure = await fails(setParticipantActive(owner, group.id, mia.id, 'deactivate'));
		expect(failure.status).toBe(409);
		expect(codes(failure)).toEqual({ participants: 'participantLinked' });
		expect(await inactiveOf(mia.id)).toBe(false);
	});

	it('reactivates a participant when a member claims it through the invite', async () => {
		const { owner, group, gus } = await setup();
		await setParticipantActive(owner, group.id, gus.id, 'deactivate');
		const joiner = await createUser(undefined, { name: 'Jo' });
		const admin = await adminClient();
		const { invite_key: key } = await admin.collection('groups').getOne(group.id);
		await joiner.pb.send(`/api/bananasplit/invite/${key}/join`, {
			method: 'POST',
			body: { participantId: gus.id }
		});
		expect(await inactiveOf(gus.id)).toBe(false);
	});

	it('answers 404 for a participant of another group and for strangers', async () => {
		const { owner, group, gus } = await setup();
		const other = await createUser();
		const foreign = await createGroup(other, []);
		const foreignParticipant = foreign.participantOf[other.user.id];
		for (const action of ['deactivate', 'activate'] as const) {
			expect(
				(await fails(setParticipantActive(owner, group.id, foreignParticipant.id, action))).status
			).toBe(404);
			expect((await fails(setParticipantActive(other, group.id, gus.id, action))).status).toBe(404);
		}
		expect(await inactiveOf(gus.id)).toBe(false);
	});

	it('is refused while the group is scheduled for deletion (423)', async () => {
		const { owner, group, gus } = await setup();
		const admin = await adminClient();
		await admin.collection('groups').update(group.id, { delete_at: '2099-01-01 00:00:00.000Z' });
		expect((await fails(setParticipantActive(owner, group.id, gus.id, 'deactivate'))).status).toBe(
			423
		);
	});

	it('cannot be set through the collection API', async () => {
		const { owner, group, gus } = await setup();
		await expect(
			owner.pb.collection('participants').update(gus.id, { inactive: true })
		).rejects.toThrow();
		expect(await inactiveOf(gus.id)).toBe(false);
	});
});

describe('POST /api/bananasplit/groups/{groupId}/invite/regenerate', () => {
	const preview = (user: TestUser, code: string) =>
		user.pb.send<Record<string, unknown>>(`/api/bananasplit/invite/${code}`, { method: 'GET' });

	it('gives the group a new key and ends the old link', async () => {
		const { owner, group } = await setup();
		const visitor = await createUser();
		const oldKey = group.invite_key as string;
		expect((await preview(visitor, oldKey)).groupName).toBe('Trip');

		const { inviteKey } = await regenerate(owner, group.id);
		expect(inviteKey).toMatch(/^[a-z0-9]{32}$/);
		expect(inviteKey).not.toBe(oldKey);

		expect((await fails(preview(visitor, oldKey))).status).toBe(404);
		expect((await preview(visitor, inviteKey)).groupName).toBe('Trip');
		const stored = await owner.pb.collection('groups').getOne(group.id);
		expect(stored.invite_key).toBe(inviteKey);
		expect(stored.rev).toBe(group.rev + 1);
	});

	it('refuses an old key for joining too', async () => {
		const { owner, group, gus } = await setup();
		const visitor = await createUser();
		const oldKey = group.invite_key as string;
		await regenerate(owner, group.id);
		const failure = await fails(
			visitor.pb.send(`/api/bananasplit/invite/${oldKey}/join`, {
				method: 'POST',
				body: { participantId: gus.id }
			})
		);
		expect(failure.status).toBe(404);
	});

	it('is for the owner only: 403 for a member, 404 for a stranger, 401 anonymous', async () => {
		const { member, group } = await setup();
		const stranger = await createUser();
		expect((await fails(regenerate(member, group.id))).status).toBe(403);
		expect((await fails(regenerate(stranger, group.id))).status).toBe(404);
		expect(
			(
				await fails(
					client().send(`/api/bananasplit/groups/${group.id}/invite/regenerate`, { method: 'POST' })
				)
			).status
		).toBe(401);
		const stored = await (await adminClient()).collection('groups').getOne(group.id);
		expect(stored.invite_key).toBe(group.invite_key);
	});

	it('rejects unverified users', async () => {
		const { group } = await setup();
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(regenerate(unverified, group.id))).status).toBe(403);
	});
});

describe('PUT /api/bananasplit/groups/{groupId}/hidden-categories', () => {
	const hide = (user: TestUser, groupId: string, categories: unknown) =>
		user.pb.send<{ id: string }>(`/api/bananasplit/groups/${groupId}/hidden-categories`, {
			method: 'PUT',
			body: { categories }
		});

	const idOf = async (key: string) =>
		(await (await adminClient()).collection('categories').getFirstListItem(`key = "${key}"`)).id;

	const hiddenOf = async (groupId: string) =>
		((await (await adminClient()).collection('groups').getOne(groupId)).hidden_categories ??
			[]) as string[];

	it('starts with nothing hidden, and lets any member replace the list', async () => {
		const { owner, member, group } = await setup();
		expect(await hiddenOf(group.id)).toEqual([]);

		const groceries = await idOf('food-and-drink.groceries');
		const taxi = await idOf('transportation.taxi');
		await hide(member, group.id, [groceries, taxi]);
		expect((await hiddenOf(group.id)).sort()).toEqual([groceries, taxi].sort());

		await hide(owner, group.id, [taxi]);
		expect(await hiddenOf(group.id)).toEqual([taxi]);

		await hide(owner, group.id, []);
		expect(await hiddenOf(group.id)).toEqual([]);
	});

	it('bumps the group revision so devices pick the change up, and logs the update', async () => {
		const { owner, group } = await setup();
		const before = await (await adminClient()).collection('groups').getOne(group.id);
		await hide(owner, group.id, [await idOf('food-and-drink.groceries')]);
		const after = await (await adminClient()).collection('groups').getOne(group.id);
		expect(after.rev).toBe(before.rev + 1);
		const activity = await (
			await adminClient()
		)
			.collection('activities')
			.getFullList({ filter: `group = "${group.id}" && activity_type = "UPDATE_GROUP"` });
		expect(activity.length).toBeGreaterThan(0);
	});

	it('drops duplicates', async () => {
		const { owner, group } = await setup();
		const groceries = await idOf('food-and-drink.groceries');
		await hide(owner, group.id, [groceries, groceries]);
		expect(await hiddenOf(group.id)).toEqual([groceries]);
	});

	it('refuses ids that are not categories, the default category and malformed bodies', async () => {
		const { owner, group } = await setup();
		const groceries = await idOf('food-and-drink.groceries');
		const general = await idOf('uncategorized.general');
		for (const categories of [
			['nope'],
			[groceries, 'nope'],
			[general],
			[groceries, general],
			[7],
			'groceries',
			null,
			Array.from({ length: 201 }, () => groceries)
		]) {
			const failure = await fails(hide(owner, group.id, categories));
			expect(failure.status, JSON.stringify(categories)).toBe(400);
			expect(codes(failure)).toEqual({ categories: 'invalidCategory' });
		}
		expect(await hiddenOf(group.id)).toEqual([]);
	});

	it('is closed to strangers (404) and anonymous callers (401)', async () => {
		const { group } = await setup();
		const stranger = await createUser();
		expect((await fails(hide(stranger, group.id, []))).status).toBe(404);
		expect(
			(
				await fails(
					client().send(`/api/bananasplit/groups/${group.id}/hidden-categories`, {
						method: 'PUT',
						body: { categories: [] }
					})
				)
			).status
		).toBe(401);
	});

	it('is not writable through the collection API, even by the owner', async () => {
		const { owner, group } = await setup();
		const groceries = await idOf('food-and-drink.groceries');
		const failure = await fails(
			owner.pb.collection('groups').update(group.id, { hidden_categories: [groceries] })
		);
		expect(failure.status).toBe(404);
		expect(await hiddenOf(group.id)).toEqual([]);
	});
});

describe('PUT /api/bananasplit/groups/{groupId}/pairwise-debts (bananasplit#170)', () => {
	const setPairwise = (user: TestUser, groupId: string, body: unknown) =>
		user.pb.send<{ id: string }>(`/api/bananasplit/groups/${groupId}/pairwise-debts`, {
			method: 'PUT',
			body
		});

	const groupRecord = async (groupId: string) =>
		(await adminClient()).collection('groups').getOne(groupId);

	const updates = async (groupId: string) =>
		(await adminClient())
			.collection('activities')
			.getFullList({ filter: `group = "${groupId}" && activity_type = "UPDATE_GROUP"` });

	it('starts off, and lets any member turn it on and off again', async () => {
		const { owner, member, group } = await setup();
		expect((await groupRecord(group.id)).pairwise_debts).toBe(false);

		expect(await setPairwise(member, group.id, { pairwise: true })).toEqual({ id: group.id });
		expect((await groupRecord(group.id)).pairwise_debts).toBe(true);

		await setPairwise(owner, group.id, { pairwise: false });
		expect((await groupRecord(group.id)).pairwise_debts).toBe(false);
	});

	it('bumps the revision and logs one update by the acting participant, and nothing when unchanged', async () => {
		const { member, group, mia } = await setup();
		const before = await groupRecord(group.id);
		const logged = (await updates(group.id)).length;

		await setPairwise(member, group.id, { pairwise: true });
		expect((await groupRecord(group.id)).rev).toBe(before.rev + 1);
		const after = await updates(group.id);
		expect(after).toHaveLength(logged + 1);
		expect(after.some((a) => a.participant === mia.id)).toBe(true);

		await setPairwise(member, group.id, { pairwise: true });
		expect((await groupRecord(group.id)).rev).toBe(before.rev + 1);
		expect(await updates(group.id)).toHaveLength(logged + 1);
	});

	it('refuses a body without a boolean', async () => {
		const { owner, group } = await setup();
		for (const body of [{}, { pairwise: 'true' }, { pairwise: 1 }, { pairwise: null }]) {
			const failure = await fails(setPairwise(owner, group.id, body));
			expect(failure.status, JSON.stringify(body)).toBe(400);
			expect(codes(failure)).toEqual({ pairwise: 'invalid' });
		}
		expect((await groupRecord(group.id)).pairwise_debts).toBe(false);
	});

	it('is closed to strangers (404), unverified (403) and anonymous callers (401)', async () => {
		const { group } = await setup();
		const stranger = await createUser();
		expect((await fails(setPairwise(stranger, group.id, { pairwise: true }))).status).toBe(404);
		const unverified = await createUser(undefined, { verified: false });
		expect((await fails(setPairwise(unverified, group.id, { pairwise: true }))).status).toBe(403);
		expect(
			(
				await fails(
					client().send(`/api/bananasplit/groups/${group.id}/pairwise-debts`, {
						method: 'PUT',
						body: { pairwise: true }
					})
				)
			).status
		).toBe(401);
		expect((await groupRecord(group.id)).pairwise_debts).toBe(false);
	});

	it('is not writable through the collection API, on create or update', async () => {
		const { owner, group } = await setup();
		const failure = await fails(
			owner.pb.collection('groups').update(group.id, { pairwise_debts: true })
		);
		expect(failure.status).toBe(404);
		expect((await groupRecord(group.id)).pairwise_debts).toBe(false);

		const fields = { name: 'Plain', currency: '€', owner: owner.user.id, members: [owner.user.id] };
		await owner.pb.collection('groups').create(fields);
		const created = await fails(
			owner.pb.collection('groups').create({ ...fields, name: 'Sneaky', pairwise_debts: true })
		);
		expect(created.status).toBe(400);
	});
});
