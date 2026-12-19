import { createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './actions.js';

test.describe('features that need a connection', () => {
	test('say so and stay disabled instead of failing', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await phone.installed();
		await openGroup(page(), group);
		await phone.goOffline();

		await page().getByRole('link', { name: 'Settings' }).click();
		await expect(page()).toHaveURL((u) => u.pathname === `/groups/${group.id}/settings`);
		await expect(page().getByRole('button', { name: 'Save changes' })).toBeDisabled();
		await expect(
			page().getByText("You're offline. Saving a group needs a connection.")
		).toBeVisible();
		await expect(page().getByRole('button', { name: 'New link' })).toBeDisabled();
		await expect(
			page().getByText("You're offline. Changing members needs a connection.")
		).toBeVisible();
		await expect(page().getByRole('button', { name: 'Leave', exact: true })).toBeDisabled();

		await page().goto('/account');
		const zone = page().getByTestId('danger-zone');
		await expect(zone.getByRole('button', { name: 'Sign out', exact: true })).toBeDisabled();
		await expect(zone.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
		await expect(
			page().getByText("You're offline. These actions need a connection.")
		).toBeVisible();

		await page().getByRole('link', { name: 'Groups', exact: true }).click();
		await expect(page().getByRole('link', { name: 'Create group' })).toHaveAttribute(
			'aria-disabled',
			'true'
		);

		await page().goto('/groups/new');
		await expect(page().getByRole('button', { name: 'Create group' })).toBeDisabled();
		await expect(page().getByText("You're offline.")).toBeVisible();

		await page().goto(`/invite/${group.inviteKey}`);
		await expect(page().getByRole('heading', { name: "Couldn't reach the server" })).toBeVisible();
		await expect(page().getByText('Joining a group needs a connection.')).toBeVisible();

		await phone.goOnline();
		await page().getByRole('button', { name: 'Try again' }).click();
		await expect(
			page().getByRole('heading', { name: `You're already in ${group.name}` })
		).toBeVisible();
	});

	test('the receipt button is disabled offline, with its reason, and works again online', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await phone.installed();
		await openGroup(page(), group);

		const button = page().getByTestId('create-from-receipt');
		await expect(button).toBeEnabled();

		await phone.goOffline();
		await expect(button).toBeDisabled();
		await expect(page().getByTitle('Reading a receipt needs a connection.')).toBeVisible();

		await phone.goOnline();
		await expect(button).toBeEnabled();
	});
});
