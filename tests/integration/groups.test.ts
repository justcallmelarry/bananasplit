import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { adminClient, client, createUser, USER_PASSWORD, uniqueEmail } from './harness.js';

type User = Awaited<ReturnType<typeof createUser>>;

async function status(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
		return 200;
	} catch (err) {
		if (err instanceof ClientResponseError) return err.status;
		throw err;
	}
}

async function createGroup(owner: User, fields: Record<string, unknown> = {}) {
	return owner.pb.collection('groups').create({
		name: 'Trip',
		owner: owner.user.id,
		members: [owner.user.id],
		...fields
	});
}

async function addMember(group: RecordModel, member: User) {
	const admin = await adminClient();
	return admin.collection('groups').update(group.id, { 'members+': member.user.id });
}

async function addParticipant(group: RecordModel, name: string, user?: User) {
	const admin = await adminClient();
	return admin
		.collection('participants')
		.create({ group: group.id, name, user: user?.user.id ?? '' });
}

describe('groups: create', () => {
	it('lets a verified user create a group they own and belong to', async () => {
		const alice = await createUser();
		const group = await createGroup(alice);
		expect(group).toMatchObject({ owner: alice.user.id, members: [alice.user.id], currency: '$' });
		expect(group.invite_key).toMatch(/^[a-z0-9]{32}$/);
		expect(group.rev).toBe(0);
	});

	it('rejects unverified users', async () => {
		const admin = await adminClient();
		const email = uniqueEmail('unverified');
		await admin.collection('users').create({
			email,
			password: USER_PASSWORD,
			passwordConfirm: USER_PASSWORD
		});
		const pb = client();
		const auth = await pb.collection('users').authWithPassword(email, USER_PASSWORD);
		const code = await status(
			pb
				.collection('groups')
				.create({ name: 'Nope', owner: auth.record.id, members: [auth.record.id] })
		);
		expect(code).toBe(400);
	});

	it('rejects guests, foreign owners, extra members and server-managed fields', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const guest = client();
		expect(
			await status(guest.collection('groups').create({ name: 'Anon', owner: alice.user.id }))
		).toBe(400);
		expect(await status(createGroup(alice, { owner: bob.user.id }))).toBe(400);
		expect(await status(createGroup(alice, { members: [alice.user.id, bob.user.id] }))).toBe(400);
		expect(await status(createGroup(alice, { members: [bob.user.id] }))).toBe(400);
		expect(await status(createGroup(alice, { invite_key: 'a'.repeat(32) }))).toBe(400);
		expect(await status(createGroup(alice, { delete_at: '2030-01-01 00:00:00.000Z' }))).toBe(400);
		expect(await status(createGroup(alice, { rev: 5 }))).toBe(400);
	});

	it('validates fields', async () => {
		const alice = await createUser();
		expect(await status(createGroup(alice, { name: 'x' }))).toBe(400);
		expect(await status(createGroup(alice, { name: 'x'.repeat(51) }))).toBe(400);
		expect(await status(createGroup(alice, { currency: 'toolong' }))).toBe(400);
		expect(await status(createGroup(alice, { currency_code: 'eur' }))).toBe(400);
		expect(await createGroup(alice, { currency: '€', currency_code: 'EUR' })).toMatchObject({
			currency: '€',
			currency_code: 'EUR'
		});
	});
});

describe('groups: access', () => {
	it('lets members list and view, and hides groups from non-members', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const mallory = await createUser();
		const group = await createGroup(alice);
		await addMember(group, bob);

		for (const member of [alice, bob]) {
			const list = await member.pb.collection('groups').getFullList();
			expect(list.map((g) => g.id)).toEqual([group.id]);
			expect((await member.pb.collection('groups').getOne(group.id)).id).toBe(group.id);
		}
		expect(await mallory.pb.collection('groups').getFullList()).toEqual([]);
		expect(await status(mallory.pb.collection('groups').getOne(group.id))).toBe(404);
		expect(await status(mallory.pb.collection('groups').update(group.id, { name: 'Pwned' }))).toBe(
			404
		);
		expect(await client().collection('groups').getFullList()).toEqual([]);
	});

	it('lets the owner edit group details but not members, owner or invite key', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const group = await createGroup(alice);
		const groups = alice.pb.collection('groups');

		const updated = await groups.update(group.id, {
			name: 'Ski trip',
			information: 'Bring snacks'
		});
		expect(updated).toMatchObject({ name: 'Ski trip', information: 'Bring snacks' });

		for (const body of [
			{ members: [alice.user.id, bob.user.id] },
			{ 'members+': bob.user.id },
			{ 'members-': alice.user.id },
			{ owner: bob.user.id },
			{ invite_key: 'b'.repeat(32) },
			{ delete_at: '2030-01-01 00:00:00.000Z' },
			{ rev: 9 }
		]) {
			expect(await status(groups.update(group.id, body)), JSON.stringify(body)).toBe(404);
		}
		const after = await groups.getOne(group.id);
		expect(after).toMatchObject({ members: [alice.user.id], owner: alice.user.id, rev: 1 });
		expect(after.invite_key).toBe(group.invite_key);
	});

	it('does not let non-owner members edit the group or add themselves elsewhere', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const group = await createGroup(alice);
		await addMember(group, bob);
		expect(await status(bob.pb.collection('groups').update(group.id, { name: 'Mine' }))).toBe(404);

		const other = await createGroup(await createUser());
		expect(
			await status(bob.pb.collection('groups').update(other.id, { 'members+': bob.user.id }))
		).toBe(404);
	});

	it('does not allow deleting groups through the API', async () => {
		const alice = await createUser();
		const group = await createGroup(alice);
		expect(await status(alice.pb.collection('groups').delete(group.id))).toBe(403);
	});
});

describe('participants', () => {
	it('are visible to group members only', async () => {
		const alice = await createUser();
		const mallory = await createUser();
		const group = await createGroup(alice);
		const p = await addParticipant(group, 'Alice', alice);
		await addParticipant(group, 'Guest Gary');

		const list = await alice.pb.collection('participants').getFullList({ sort: 'name' });
		expect(list.map((x) => x.name)).toEqual(['Alice', 'Guest Gary']);
		expect(await mallory.pb.collection('participants').getFullList()).toEqual([]);
		expect(await status(mallory.pb.collection('participants').getOne(p.id))).toBe(404);
	});

	it('cannot be written by clients', async () => {
		const alice = await createUser();
		const group = await createGroup(alice);
		const p = await addParticipant(group, 'Alice', alice);
		const participants = alice.pb.collection('participants');
		expect(await status(participants.create({ group: group.id, name: 'Sneaky' }))).toBe(403);
		expect(await status(participants.update(p.id, { name: 'Renamed' }))).toBe(403);
		expect(await status(participants.delete(p.id))).toBe(403);
	});

	it('enforces unique users and case-insensitive unique names per group', async () => {
		const alice = await createUser();
		const group = await createGroup(alice);
		await addParticipant(group, 'Alice', alice);
		expect(await status(addParticipant(group, 'Alice again', alice))).toBe(400);
		expect(await status(addParticipant(group, 'alice'))).toBe(400);
		expect(await status(addParticipant(group, 'A'))).toBe(400);

		const other = await createGroup(alice);
		await addParticipant(other, 'Alice', alice);
	});

	it('are deleted with their group', async () => {
		const alice = await createUser();
		const group = await createGroup(alice);
		await addParticipant(group, 'Alice', alice);
		await addParticipant(group, 'Guest');
		const admin = await adminClient();
		await admin.collection('groups').delete(group.id);
		const left = await admin
			.collection('participants')
			.getFullList({ filter: admin.filter('group = {:g}', { g: group.id }) });
		expect(left).toEqual([]);
	});
});
