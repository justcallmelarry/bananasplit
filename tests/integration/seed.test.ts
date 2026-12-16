/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { DEMO_USERS, reset, seed, type SeedOptions } from '../../scripts/seed.ts';
import { adminClient, pbUrl, SUPERUSER_EMAIL, SUPERUSER_PASSWORD } from './harness.js';

const options = (): SeedOptions => ({
	url: pbUrl(),
	superuser: { email: SUPERUSER_EMAIL, password: SUPERUSER_PASSWORD }
});

async function snapshot() {
	const admin = await adminClient();
	const owners = await admin.collection('users').getFullList({
		filter: DEMO_USERS.map((u) => admin.filter('email = {:e}', { e: u.email })).join(' || ')
	});
	const groups = await admin.collection('groups').getFullList({
		filter: owners.map((u) => admin.filter('owner = {:o}', { o: u.id })).join(' || ') || 'id = ""',
		sort: 'name'
	});
	const counts = async (collection: string) =>
		(await admin.collection(collection).getFullList()).length;
	return {
		users: owners.length,
		groups,
		expenses: await counts('expenses'),
		participants: await counts('participants'),
		series: await admin.collection('recurring_series').getFullList()
	};
}

describe('the dev seed script (bananasplit#50)', () => {
	it('builds the demo data, twice over without duplicating, and resets only its own', async () => {
		const first = await seed(options());
		expect(first.groups).toBe(5);
		expect(first.created).toBeGreaterThanOrEqual(55);
		expect(first.existing).toBe(0);

		const afterFirst = await snapshot();
		expect(afterFirst.users).toBe(3);

		const participantsPerGroup = await Promise.all(
			afterFirst.groups.map(async (group) => {
				const admin = await adminClient();
				const rows = await admin
					.collection('participants')
					.getFullList({ filter: admin.filter('group = {:g}', { g: group.id }) });
				return rows.length;
			})
		);
		expect(participantsPerGroup.sort((a, b) => a - b)).toEqual([2, 2, 3, 7, 20]);

		expect(afterFirst.series.map((s) => s.status).sort()).toEqual(
			expect.arrayContaining(['active', 'paused', 'ended'])
		);
		const flat = afterFirst.groups.find((g) => g.name === 'Flat 4B')!;
		const rent = afterFirst.series.find((s) => s.group === flat.id && s.status === 'active')!;
		expect(rent.occurrences).toBeGreaterThanOrEqual(1);

		const holiday = afterFirst.groups.find((g) => g.name.startsWith('Old holiday'))!;
		expect(holiday.delete_at).not.toBe('');

		const second = await seed(options());
		expect(second.created).toBe(0);
		expect(second.existing).toBe(first.created + first.existing);
		const afterSecond = await snapshot();
		expect(afterSecond.expenses).toBe(afterFirst.expenses);
		expect(afterSecond.participants).toBe(afterFirst.participants);
		expect(afterSecond.groups.map((g) => g.id)).toEqual(afterFirst.groups.map((g) => g.id));
		expect(afterSecond.series.map((s) => s.status).sort()).toEqual(
			afterFirst.series.map((s) => s.status).sort()
		);

		const removed = await reset(options());
		expect(removed).toEqual({ users: 3, groups: 5 });
		const empty = await snapshot();
		expect(empty).toMatchObject({ users: 0, groups: [], expenses: 0, participants: 0 });
		expect(empty.series).toEqual([]);

		await reset(options());
	});

	it('adds a group with hundreds of expenses with --large', async () => {
		const summary = await seed({ ...options(), large: true });
		expect(summary.groups).toBe(6);
		expect(summary.created).toBeGreaterThanOrEqual(650);
		const admin = await adminClient();
		const archive = await admin
			.collection('groups')
			.getFirstListItem(admin.filter('name = {:n}', { n: 'Archive (large)' }));
		const expenses = await admin
			.collection('expenses')
			.getList(1, 1, { filter: admin.filter('group = {:g}', { g: archive.id }) });
		expect(expenses.totalItems).toBe(600);
		await reset(options());
		// About 650 expenses through the real routes: 17-19 s alone, more beside the other files.
	}, 60_000);

	it('leaves other users and their groups alone when resetting', async () => {
		const admin = await adminClient();
		const other = await admin.collection('users').create({
			email: 'someone-else@example.com',
			password: 'user-password-123',
			passwordConfirm: 'user-password-123',
			verified: true
		});
		await seed(options());
		await reset(options());
		await expect(admin.collection('users').getOne(other.id)).resolves.toMatchObject({
			id: other.id
		});
	});
});
