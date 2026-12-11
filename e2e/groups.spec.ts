import { createExpense, createGroup, createUser, groupOf, unique } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup, openSettings } from './pages.js';

test.describe('creating a group', () => {
	test('creates a group with participants and marks one as me', async ({ as, user }) => {
		const page = await as(user);
		const name = unique('Lisbon');
		await page.goto('/groups/new');
		await page.getByLabel('Group name').fill(name);
		await page.getByLabel('Participant 1', { exact: true }).fill('Ada');
		await page.getByLabel('Participant 2', { exact: true }).fill('Grace');
		await page.getByRole('button', { name: 'Add participant' }).click();
		await page.getByLabel('Participant 3', { exact: true }).fill('Linus');
		await page.getByRole('radio', { name: 'Grace is me' }).click();
		await page.getByRole('button', { name: 'Create group' }).click();

		await expect(page).toHaveURL((u) => /^\/groups\/[^/]+\/expenses$/.test(u.pathname));
		await expect(page.getByRole('heading', { name })).toBeVisible();

		await page.getByRole('link', { name: 'Settings' }).click();
		for (const participant of ['Ada', 'Grace', 'Linus']) {
			await expect(page.getByRole('button', { name: `Remove ${participant}` })).toBeVisible();
		}
		await expect(page.getByRole('button', { name: 'Actions for Grace' })).toBeVisible();
	});

	test('asks for a group name before creating anything', async ({ as, user }) => {
		const page = await as(user);
		await page.goto('/groups/new');
		await page.getByRole('button', { name: 'Create group' }).click();
		await expect(page.getByText('Enter a group name.')).toBeVisible();
		await expect(page).toHaveURL((u) => u.pathname === '/groups/new');
	});
});

test.describe('group settings', () => {
	test('renames the group and edits its participants', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const page = await as(owner);
		await openSettings(page, group);

		const renamed = unique('Renamed');
		await page.getByLabel('Group name').fill(renamed);
		await page.getByRole('button', { name: 'Remove Sam' }).click();
		await page.getByRole('button', { name: 'Add participant' }).click();
		await page.getByLabel('Participant 3', { exact: true }).fill('Robin');
		await page.getByRole('button', { name: 'Save changes' }).click();

		await expect(page.getByText('Group saved')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove Robin' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Remove Sam' })).toHaveCount(0);
		expect((await groupOf(owner, group.id))?.name).toBe(renamed);
	});

	test('keeps a participant with expenses and one linked to an account', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const [self, pat] = [owner.name, 'Pat'].map((name) =>
			group.participants.find((p) => p.name === name)!
		);
		await createExpense(owner, group, { paidBy: self.id, paidFor: [self.id, pat.id] });
		const page = await as(owner);
		await openSettings(page, group);

		await expect(page.getByRole('button', { name: 'Remove Pat' })).toBeDisabled();
		await expect(page.getByText('Has expenses, so it cannot be removed.').first()).toBeVisible();
		await expect(page.getByRole('button', { name: `Remove ${owner.name}` })).toBeDisabled();
		await expect(page.getByRole('button', { name: 'Remove Sam' })).toBeEnabled();
	});

	test('a participant that gained expenses elsewhere cannot be removed by a stale form', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const page = await as(owner);
		await openSettings(page, group);

		const sam = group.participants.find((p) => p.name === 'Sam')!;
		const self = group.participants.find((p) => p.name === owner.name)!;
		await createExpense(owner, group, { paidBy: self.id, paidFor: [self.id, sam.id] });

		await page.getByRole('button', { name: 'Remove Sam' }).click();
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(
			page.getByText('A participant you removed has expenses, so it cannot be removed.')
		).toBeVisible();
		await expect(page.getByText('Group saved')).toHaveCount(0);
	});
});

test.describe('leaving and access', () => {
	test('a member leaves and loses the group', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const member = await createUser();
		const joiner = await as(member);
		await joiner.goto(`/invite/${group.inviteKey}`);
		await joiner.getByRole('radio', { name: 'Pat' }).click();
		await joiner.getByRole('button', { name: 'Join group' }).click();
		await expect(joiner).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await joiner.getByRole('link', { name: 'Settings' }).click();
		await joiner.getByRole('button', { name: 'Leave group' }).click();
		await joiner.getByRole('alertdialog').getByRole('button', { name: 'Leave group' }).click();

		await expect(joiner).toHaveURL((u) => u.pathname === '/groups');
		await expect(joiner.getByRole('link', { name: group.name })).toHaveCount(0);
		expect(await groupOf(member, group.id)).toBeNull();
		expect((await groupOf(owner, group.id))?.members).toEqual([owner.id]);
	});

	test('the owner cannot leave until someone else owns the group', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openSettings(page, group);

		await expect(page.getByRole('button', { name: 'Leave group' })).toBeDisabled();
		await expect(page.getByText('You own this group.')).toBeVisible();
	});

	test('someone outside the group gets a 404, not the group', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(await createUser());
		await page.goto(`/groups/${group.id}/expenses`);
		await expect(page.getByText('Page not found')).toBeVisible();
		await expect(page.getByText(group.name)).toHaveCount(0);
	});

	test('the group list shows only own groups and opens them', async ({ as }) => {
		const owner = await createUser();
		const mine = await createGroup(owner);
		const other = await createGroup(await createUser());
		const page = await as(owner);
		await page.goto('/groups');
		await expect(page.getByRole('link', { name: mine.name })).toBeVisible();
		await expect(page.getByRole('link', { name: other.name })).toHaveCount(0);
		await openGroup(page, mine);
	});
});
