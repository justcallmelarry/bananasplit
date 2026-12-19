import {
	addParticipant,
	createExpense,
	createGroup,
	createUser,
	groupOf,
	participantsOf,
	unique
} from './api.js';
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
	test('renames the group and changes its details', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const page = await as(owner);
		await openSettings(page, group);

		const renamed = unique('Renamed');
		await page.getByLabel('Group name').fill(renamed);
		await page.getByRole('button', { name: 'Save changes' }).click();

		await expect(page.getByText('Group saved')).toBeVisible();
		expect((await groupOf(owner, group.id))?.name).toBe(renamed);
	});

	test('adds, renames and removes participants one at a time', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const page = await as(owner);
		await openSettings(page, group);
		const list = page.getByTestId('participants');

		await page.getByLabel('New participant').fill('Robin');
		await page.getByRole('button', { name: 'Add participant' }).click();
		await expect(list.getByText('Robin', { exact: true })).toBeVisible();

		await page.getByRole('button', { name: 'Rename Pat' }).click();
		await page.getByLabel('Name of Pat').fill('Patricia');
		await page.getByRole('button', { name: 'Save name' }).click();
		await expect(list.getByText('Patricia', { exact: true })).toBeVisible();
		await expect(list.getByText('Pat', { exact: true })).toHaveCount(0);

		await page.getByRole('button', { name: 'Remove Sam' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
		await expect(list.getByText('Sam', { exact: true })).toHaveCount(0);
		await expect(page.getByText('Sam removed')).toBeVisible();
	});

	test('refuses a name someone already has', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const page = await as(owner);
		await openSettings(page, group);

		await page.getByLabel('New participant').fill('pat');
		await page.getByRole('button', { name: 'Add participant' }).click();
		await expect(page.getByText('Another participant already has this name.')).toBeVisible();
		await expect(page.getByTestId('participants').getByRole('listitem')).toHaveCount(2);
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

	test('a participant that gained expenses elsewhere cannot be removed from a stale page', async ({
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
		const dialog = page.getByRole('alertdialog');
		await dialog.getByRole('button', { name: 'Remove' }).click();
		await expect(
			dialog.getByText('This participant has expenses, so it cannot be removed.')
		).toBeVisible();
	});

	test('someone else adding a participant does not undo mine', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const page = await as(owner);
		await openSettings(page, group);

		await addParticipant(owner, group.id, 'Elsewhere');
		await page.getByLabel('New participant').fill('Here');
		await page.getByRole('button', { name: 'Add participant' }).click();
		await expect(page.getByText('Participant added')).toBeVisible();

		const names = (await participantsOf(owner, group.id)).map((p) => p.name);
		expect(names.sort()).toEqual([owner.name, 'Elsewhere', 'Here', 'Pat'].sort());
	});
});

test.describe('the Add expense shortcut', () => {
	test('opens the new-expense form of the group opened last', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await page.goto('/add-expense');
		await expect(page).toHaveURL((u) => u.pathname === '/groups');

		await openGroup(page, group);
		// The group is remembered once it has loaded, which the URL alone does not show.
		await expect(page.getByRole('heading', { name: group.name })).toBeVisible();
		await page.goto('/add-expense');
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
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
		await joiner.getByRole('button', { name: 'Leave', exact: true }).click();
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

		await expect(page.getByRole('button', { name: 'Leave', exact: true })).toBeDisabled();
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
