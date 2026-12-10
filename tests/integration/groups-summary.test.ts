/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { addGuest, createExpense, createGroup } from './fixtures.js';
import { adminClient, client, createUser } from './harness.js';

const ROUTE = '/api/bananasplit/groups/summary';

type Summary = {
	id: string;
	name: string;
	participantCount: number;
	lastExpenseDate: string;
	favorite: boolean;
};

describe('GET /api/bananasplit/groups/summary', () => {
	it('summarises each of the caller’s groups and nobody else’s', async () => {
		const alice = await createUser(undefined, { name: 'Alice' });
		const bob = await createUser(undefined, { name: 'Bob' });
		const trip = await createGroup(alice, [bob], { name: 'Trip' });
		const flat = await createGroup(alice, [], { name: 'Flat' });
		const secret = await createGroup(bob, [], { name: 'Bob only' });
		await addGuest(trip.group, 'Carol');

		const pa = trip.participantOf[alice.user.id];
		const pb = trip.participantOf[bob.user.id];
		await createExpense(trip.group, pa, [{ participant: pb, amount: 500 }], {
			expense_date: '2026-08-01'
		});
		await createExpense(trip.group, pa, [{ participant: pb, amount: 500 }], {
			expense_date: '2026-09-15'
		});
		await createExpense(trip.group, pa, [{ participant: pb, amount: 500 }], {
			expense_date: '2026-09-02'
		});
		await createExpense(
			secret.group,
			secret.participantOf[bob.user.id],
			[{ participant: secret.participantOf[bob.user.id], amount: 100 }],
			{ expense_date: '2026-12-31' }
		);

		const { groups } = await alice.pb.send<{ groups: Summary[] }>(ROUTE, {});
		const byName = Object.fromEntries(groups.map((g) => [g.name, g]));

		expect(Object.keys(byName).sort()).toEqual(['Flat', 'Trip']);
		expect(byName.Trip).toEqual({
			id: trip.group.id,
			name: 'Trip',
			participantCount: 3,
			lastExpenseDate: '2026-09-15',
			favorite: false
		});
		expect(byName.Flat).toEqual({
			id: flat.group.id,
			name: 'Flat',
			participantCount: 1,
			lastExpenseDate: '',
			favorite: false
		});
	});

	it('reports the caller’s own favorites only', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const { group } = await createGroup(alice, [bob]);
		await alice.pb
			.collection('user_group_prefs')
			.create({ user: alice.user.id, group: group.id, favorite: true });
		await bob.pb
			.collection('user_group_prefs')
			.create({ user: bob.user.id, group: group.id, favorite: false });

		const mine = await alice.pb.send<{ groups: Summary[] }>(ROUTE, {});
		const theirs = await bob.pb.send<{ groups: Summary[] }>(ROUTE, {});
		expect(mine.groups.map((g) => g.favorite)).toEqual([true]);
		expect(theirs.groups.map((g) => g.favorite)).toEqual([false]);
	});

	it('is empty for someone without groups', async () => {
		const loner = await createUser();
		expect(await loner.pb.send(ROUTE, {})).toEqual({ groups: [] });
	});

	it('drops a group once the caller is no longer a member', async () => {
		const alice = await createUser();
		const bob = await createUser();
		const { group } = await createGroup(alice, [bob]);
		const admin = await adminClient();
		await admin.collection('groups').update(group.id, { 'members-': bob.user.id });

		expect(await bob.pb.send(ROUTE, {})).toEqual({ groups: [] });
		expect((await alice.pb.send<{ groups: Summary[] }>(ROUTE, {})).groups).toHaveLength(1);
	});

	it('lists every group when there are many', async () => {
		const alice = await createUser();
		for (let i = 0; i < 12; i++) await createGroup(alice, [], { name: `Group ${i}` });
		const { groups } = await alice.pb.send<{ groups: Summary[] }>(ROUTE, {});
		expect(groups).toHaveLength(12);
	});

	it('rejects anonymous callers', async () => {
		await expect(client().send(ROUTE, {})).rejects.toMatchObject({ status: 401 });
	});

	it('rejects unverified users', async () => {
		const me = await createUser(undefined, { verified: false });
		await expect(me.pb.send(ROUTE, {})).rejects.toMatchObject({ status: 403 });
	});
});
