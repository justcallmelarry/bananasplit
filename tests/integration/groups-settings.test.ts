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
		participants: [olive, mia, gus, ann].map((p) => ({ id: p.id, name: p.name })),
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

	it('renames, adds and removes unused participants in one go', async () => {
		const { owner, group, olive, mia, gus, ann } = await setup();
		await edit(owner, group.id, {
			name: 'Trip',
			currency: '€',
			currencyCode: 'EUR',
			participants: [
				{ id: olive.id, name: olive.name },
				{ id: mia.id, name: mia.name },
				{ id: gus.id, name: 'Gustav' },
				{ name: 'Zed' }
			]
		});

		const after = await participantsOf(group.id);
		expect(after.map((p) => p.name).sort()).toEqual(['Gustav', 'Mia', 'Olive', 'Zed']);
		expect(after.find((p) => p.name === 'Gustav')?.id).toBe(gus.id);
		expect(after.find((p) => p.id === ann.id)).toBeUndefined();
		expect(after.find((p) => p.name === 'Zed')?.user).toBe('');
	});

	it('handles renames that swap or chain names', async () => {
		const { owner, group, olive, mia, gus, ann } = await setup();
		await edit(owner, group.id, {
			name: 'Trip',
			currency: '€',
			currencyCode: 'EUR',
			participants: [
				{ id: olive.id, name: olive.name },
				{ id: mia.id, name: mia.name },
				{ id: gus.id, name: 'Ann' },
				{ id: ann.id, name: 'Gus' }
			]
		});
		const after = await participantsOf(group.id);
		expect(after.find((p) => p.id === gus.id)?.name).toBe('Ann');
		expect(after.find((p) => p.id === ann.id)?.name).toBe('Gus');

		await edit(owner, group.id, {
			name: 'Trip',
			currency: '€',
			currencyCode: 'EUR',
			participants: [
				{ id: olive.id, name: olive.name },
				{ id: mia.id, name: mia.name },
				{ id: gus.id, name: 'Cleo' },
				{ id: ann.id, name: 'Ann' }
			]
		});
		expect(await namesOf(group.id)).toEqual(['Ann', 'Cleo', 'Mia', 'Olive']);
	});

	it('allows a name that only changes case and the name of a participant removed in the same edit', async () => {
		const { owner, group, olive, mia, gus, ann } = await setup();
		await edit(owner, group.id, {
			name: 'Trip',
			currency: '€',
			currencyCode: 'EUR',
			participants: [
				{ id: olive.id, name: olive.name },
				{ id: mia.id, name: mia.name },
				{ id: gus.id, name: 'GUS' },
				{ name: 'Ann' }
			]
		});
		const after = await participantsOf(group.id);
		expect(after.map((p) => p.name).sort()).toEqual(['Ann', 'GUS', 'Mia', 'Olive']);
		expect(after.find((p) => p.name === 'Ann')?.id).not.toBe(ann.id);
	});

	it('rejects duplicate names, field by field, and changes nothing', async () => {
		const { owner, group, body, olive, mia } = await setup();
		const failure = await fails(
			edit(
				owner,
				group.id,
				body({
					name: 'Changed',
					participants: [
						{ id: olive.id, name: 'Olive' },
						{ id: mia.id, name: 'olive' },
						{ name: 'X' }
					]
				})
			)
		);
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual({
			'participants.1.name': 'duplicateParticipantName',
			'participants.2.name': 'min2'
		});
		expect((await adminClient().then((a) => a.collection('groups').getOne(group.id))).name).toBe(
			'Trip'
		);
		expect(await participantsOf(group.id)).toHaveLength(4);
	});

	it('refuses to remove a participant with expenses (409) and keeps everything', async () => {
		const { owner, group, body, olive, mia, gus, ann } = await setup();
		await createExpense(group, olive, [
			{ participant: olive, amount: 500 },
			{ participant: gus, amount: 500 }
		]);

		const failure = await fails(
			edit(
				owner,
				group.id,
				body({
					name: 'Changed',
					participants: [mia, olive, ann].map((p) => ({ id: p.id, name: p.name }))
				})
			)
		);
		expect(failure.status).toBe(409);
		expect(codes(failure)).toEqual({ participants: 'participantInUse' });

		const after = await participantsOf(group.id);
		expect(after).toHaveLength(4);
		const admin = await adminClient();
		expect(await admin.collection('expenses').getFullList()).toHaveLength(1);
		expect((await admin.collection('groups').getOne(group.id)).name).toBe('Trip');
	});

	it('refuses to remove the payer of an expense', async () => {
		const { owner, group, body, olive, mia, gus, ann } = await setup();
		await createExpense(group, gus, [{ participant: olive, amount: 700 }]);
		const failure = await fails(
			edit(
				owner,
				group.id,
				body({ participants: [olive, mia, ann].map((p) => ({ id: p.id, name: p.name })) })
			)
		);
		expect(failure.status).toBe(409);
		expect(codes(failure)).toEqual({ participants: 'participantInUse' });
	});

	it('refuses to remove a participant linked to an account', async () => {
		const { owner, group, body, olive, gus, ann } = await setup();
		const failure = await fails(
			edit(
				owner,
				group.id,
				body({ participants: [olive, gus, ann].map((p) => ({ id: p.id, name: p.name })) })
			)
		);
		expect(failure.status).toBe(409);
		expect(codes(failure)).toEqual({ participants: 'participantLinked' });
		expect(await participantsOf(group.id)).toHaveLength(4);
	});

	it('answers 409 for a participant id that is gone and 400 for one listed twice', async () => {
		const { owner, group, body, olive, mia, gus } = await setup();
		const admin = await adminClient();
		await admin.collection('participants').delete(gus.id);

		const gone = await fails(
			edit(
				owner,
				group.id,
				body({ participants: [olive, mia, gus].map((p) => ({ id: p.id, name: p.name })) })
			)
		);
		expect(gone.status).toBe(409);
		expect(codes(gone)).toEqual({ 'participants.2.id': 'participantGone' });

		const twice = await fails(
			edit(
				owner,
				group.id,
				body({
					participants: [
						{ id: olive.id, name: 'Olive' },
						{ id: olive.id, name: 'Olivia' }
					]
				})
			)
		);
		expect(twice.status).toBe(400);
	});

	it('does not edit another group’s participants', async () => {
		const { owner, group, body, olive, mia } = await setup();
		const other = await createUser();
		const foreign = await createGroup(other, []);
		const foreignParticipant = foreign.participantOf[other.user.id];
		const failure = await fails(
			edit(
				owner,
				group.id,
				body({
					participants: [
						{ id: olive.id, name: olive.name },
						{ id: mia.id, name: mia.name },
						{ id: foreignParticipant.id, name: 'Hijacked' }
					]
				})
			)
		);
		expect(failure.status).toBe(409);
		const untouched = (await adminClient())
			.collection('participants')
			.getOne(foreignParticipant.id);
		expect((await untouched).name).toBe(foreignParticipant.name);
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
