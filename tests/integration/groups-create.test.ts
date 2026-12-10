/// <reference types="node" />
import { ClientResponseError, type RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { adminClient, client, createUser } from './harness.js';

const ROUTE = '/api/bananasplit/groups';

const body = (overrides: Record<string, unknown> = {}) => ({
	name: 'Lisbon trip',
	information: 'Flights on Friday',
	currency: '€',
	currencyCode: 'EUR',
	participants: [{ name: 'Alice' }, { name: 'Bob' }, { name: 'Chloé' }],
	me: 1,
	...overrides
});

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

async function participantsOf(groupId: string): Promise<RecordModel[]> {
	const admin = await adminClient();
	return admin
		.collection('participants')
		.getFullList({ filter: admin.filter('group = {:g}', { g: groupId }), sort: 'created,name' });
}

describe('POST /api/bananasplit/groups', () => {
	it('creates the group, its participants and links the creator in one go', async () => {
		const me = await createUser(undefined, { name: 'Bob Builder' });
		const { id } = await me.pb.send<{ id: string }>(ROUTE, { method: 'POST', body: body() });

		const group = await me.pb.collection('groups').getOne(id);
		expect(group).toMatchObject({
			name: 'Lisbon trip',
			information: 'Flights on Friday',
			currency: '€',
			currency_code: 'EUR',
			owner: me.user.id,
			members: [me.user.id],
			delete_at: '',
			rev: 0
		});
		expect(group.invite_key).toMatch(/^[a-z0-9]{32}$/);

		const participants = await participantsOf(id);
		expect(participants.map((p) => [p.name, p.user])).toEqual(
			expect.arrayContaining([
				['Alice', ''],
				['Bob', me.user.id],
				['Chloé', '']
			])
		);
		expect(participants).toHaveLength(3);
		// The member can read what the route wrote through the normal rules.
		expect(await me.pb.collection('participants').getFullList()).toHaveLength(3);
	});

	it('trims names and keeps a custom currency without a code', async () => {
		const me = await createUser();
		const { id } = await me.pb.send<{ id: string }>(ROUTE, {
			method: 'POST',
			body: body({
				name: '  Flat 4B ',
				currency: ' kr ',
				currencyCode: '',
				information: undefined,
				participants: [{ name: ' Ana ' }, { name: '🦄🦄' }],
				me: 0
			})
		});
		const group = await me.pb.collection('groups').getOne(id);
		expect(group).toMatchObject({ name: 'Flat 4B', currency: 'kr', currency_code: '' });
		expect((await participantsOf(id)).map((p) => p.name).sort()).toEqual(['Ana', '🦄🦄']);
	});

	it('creates the creator from their name when me is left out', async () => {
		const me = await createUser(undefined, { name: 'Dana' });
		const { id } = await me.pb.send<{ id: string }>(ROUTE, {
			method: 'POST',
			body: body({ me: undefined })
		});
		const participants = await participantsOf(id);
		expect(participants).toHaveLength(4);
		expect(participants.find((p) => p.user === me.user.id)?.name).toBe('Dana');
	});

	it.each([
		['a name that clashes with a listed participant', 'alice'],
		['a name too short for a participant', 'D']
	])('asks which participant is me for %s', async (_, name) => {
		const me = await createUser(undefined, { name });
		const failure = await fails(me.pb.send(ROUTE, { method: 'POST', body: body({ me: null }) }));
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual({ me: 'meRequired' });
	});

	it('reports invalid input as field errors with the schema keys', async () => {
		const me = await createUser();
		const failure = await fails(
			me.pb.send(ROUTE, {
				method: 'POST',
				body: body({
					name: 'x',
					currency: 'kronor',
					currencyCode: 'eur',
					participants: [{ name: 'Al' }, { name: 'al' }, { name: '🦄' }],
					me: 7
				})
			})
		);
		expect(failure.status).toBe(400);
		expect(codes(failure)).toEqual({
			name: 'min2',
			currency: 'max5',
			currencyCode: 'currencyCode',
			'participants.1.name': 'duplicateParticipantName',
			'participants.2.name': 'min2',
			me: 'invalid'
		});
	});

	it('rejects empty and oversized participant lists', async () => {
		const me = await createUser();
		const many = Array.from({ length: 101 }, (_, i) => ({ name: `P${i}` }));
		for (const [participants, code] of [
			[[], 'min1'],
			[many, 'max100']
		] as const) {
			const failure = await fails(
				me.pb.send(ROUTE, { method: 'POST', body: body({ participants, me: 0 }) })
			);
			expect(codes(failure)).toEqual({ participants: code });
		}
	});

	it('ignores attempts to set owner, members, invite key or participant users', async () => {
		const me = await createUser();
		const other = await createUser();
		const { id } = await me.pb.send<{ id: string }>(ROUTE, {
			method: 'POST',
			body: {
				...body({ participants: [{ name: 'Alice', user: other.user.id }, { name: 'Bob' }] }),
				owner: other.user.id,
				members: [other.user.id],
				invite_key: 'a'.repeat(32),
				delete_at: '2030-01-01 00:00:00.000Z'
			}
		});
		const group = await me.pb.collection('groups').getOne(id);
		expect(group).toMatchObject({ owner: me.user.id, members: [me.user.id], delete_at: '' });
		expect(group.invite_key).not.toBe('a'.repeat(32));
		const linked = (await participantsOf(id)).filter((p) => p.user);
		expect(linked.map((p) => [p.name, p.user])).toEqual([['Bob', me.user.id]]);
		await expect(other.pb.collection('groups').getOne(id)).rejects.toMatchObject({ status: 404 });
	});

	it('rejects anonymous callers', async () => {
		const failure = await fails(client().send(ROUTE, { method: 'POST', body: body() }));
		expect(failure.status).toBe(401);
	});

	it('rejects unverified users and creates nothing', async () => {
		const me = await createUser(undefined, { verified: false });
		const failure = await fails(me.pb.send(ROUTE, { method: 'POST', body: body() }));
		expect(failure.status).toBe(403);
		const admin = await adminClient();
		const owned = await admin
			.collection('groups')
			.getFullList({ filter: admin.filter('owner = {:u}', { u: me.user.id }) });
		expect(owned).toEqual([]);
	});

	it('rejects superusers, who are not users', async () => {
		const admin = await adminClient();
		const failure = await fails(admin.send(ROUTE, { method: 'POST', body: body() }));
		expect([401, 403]).toContain(failure.status);
	});

	it('rolls everything back when a save fails inside the transaction', async () => {
		const me = await createUser();
		const admin = await adminClient();
		// Fault injection: cap participant names at 3 characters, so the group and "Ab" save and
		// then "Bobby" fails.
		const collection = await admin.collections.getOne('participants');
		const original = collection.fields;
		await admin.collections.update('participants', {
			fields: original.map((f) => (f.name === 'name' ? { ...f, max: 3 } : f))
		});
		try {
			const failure = await fails(
				me.pb.send(ROUTE, {
					method: 'POST',
					body: body({ participants: [{ name: 'Ab' }, { name: 'Bobby' }], me: 0 })
				})
			);
			expect(failure.status).toBe(400);
		} finally {
			await admin.collections.update('participants', { fields: original });
		}
		const filter = admin.filter('owner = {:u}', { u: me.user.id });
		expect(await admin.collection('groups').getFullList({ filter })).toEqual([]);
		const orphans = admin.filter('name = {:n}', { n: 'Ab' });
		expect(await admin.collection('participants').getFullList({ filter: orphans })).toEqual([]);
	});
});
