import { createGroup, createUser, joinGroup, scheduleDeletion } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup, openSettings } from './pages.js';

test.describe('group deletion', () => {
	test('the owner schedules a deletion, sees it in the list, and restores it', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);

		await openSettings(page, group);
		const zone = page.getByTestId('danger-zone');
		const widths = await zone
			.getByRole('button')
			.evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().width));
		expect(widths).toHaveLength(3);
		expect(new Set(widths).size).toBe(1);
		await expect(
			zone.getByRole('button', { name: 'Delete', exact: true })
		).toHaveAccessibleDescription('Delete group');
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		const dialog = page.getByRole('alertdialog', { name: `Delete ${group.name}?` });
		await expect(dialog).toContainText('deleted for good on');
		await dialog.getByRole('button', { name: 'Delete group' }).click();

		await expect(page).toHaveURL((u) => u.pathname === '/groups');
		const scheduled = page.getByTestId('scheduled-groups');
		await expect(scheduled.getByText(group.name)).toBeVisible();
		await expect(scheduled.getByText(/^Deleted on /)).toBeVisible();

		await scheduled.getByRole('button', { name: 'Restore group' }).click();
		await expect(page.getByTestId('scheduled-groups')).toHaveCount(0);
		await expect(page.getByRole('list', { name: 'Groups' }).getByText(group.name)).toBeVisible();
	});

	test('a scheduled group is read-only, and only the owner can restore it', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const member = await createUser();
		await joinGroup(member, group, 'Mia');
		await scheduleDeletion(owner, group.id);

		const ownerPage = await as(owner);
		await openGroup(ownerPage, group);
		await expect(ownerPage.getByText(/scheduled for deletion on/)).toBeVisible();
		await expect(ownerPage.getByRole('link', { name: 'Add expense' })).toHaveCount(0);
		await ownerPage.goto(`/groups/${group.id}/expenses/create`);
		await expect(ownerPage.getByText('This group is read-only')).toBeVisible();
		await ownerPage.getByRole('link', { name: 'Settings' }).click();
		await expect(ownerPage.getByTestId('settings-locked')).toBeVisible();
		await expect(ownerPage.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);

		const memberPage = await as(member);
		await openGroup(memberPage, group);
		await expect(memberPage.getByText(/scheduled for deletion on/)).toBeVisible();
		await expect(memberPage.getByRole('button', { name: 'Restore group' })).toHaveCount(0);

		await ownerPage.getByRole('button', { name: 'Restore group' }).click();
		await expect(ownerPage.getByText(/scheduled for deletion on/)).toHaveCount(0);
		await ownerPage.getByRole('link', { name: 'Expenses' }).click();
		await expect(ownerPage.getByRole('link', { name: 'Add expense' })).toBeVisible();
	});

	test('a member does not get the delete button', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const member = await createUser();
		await joinGroup(member, group, 'Mia');
		const page = await as(member);
		await openSettings(page, group);
		await expect(page.getByRole('button', { name: 'Leave', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
	});
});
