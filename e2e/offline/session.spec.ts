import { createGroup, createUser, serverExpenses } from '../api.js';
import { expect, test } from './fixtures.js';
import { addExpense, expenseLink, openGroup } from './actions.js';
import { PASSWORD } from '../env.js';

test.describe('the session while offline', () => {
	test('an expired token keeps the app usable and re-authentication keeps the outbox', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.goOffline();
		await addExpense(phone.page, group, { title: 'Before expiry', amount: '12.00' });

		await phone.expireSession();
		await phone.restart(`/groups/${group.id}/expenses`);
		await expect(phone.page.getByText('Sign in again to sync your changes.')).toBeVisible();
		await expect(expenseLink(phone.page, 'Before expiry')).toBeVisible();
		await addExpense(phone.page, group, { title: 'After expiry', amount: '8.00' });

		await phone.goOnline();
		expect(await serverExpenses(owner, group.id)).toHaveLength(0);
		const dialog = phone.page.getByRole('dialog', { name: 'Sign in again' });
		await dialog.getByLabel('Password').fill(PASSWORD);
		await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();

		await expect(phone.page.getByTestId('connectivity-status')).toHaveAttribute(
			'data-mode',
			'idle'
		);
		await expect
			.poll(async () => (await serverExpenses(owner, group.id)).map((e) => e.title).sort())
			.toEqual(['After expiry', 'Before expiry']);
	});

	test('signing out with unsynced changes warns, and can be called off', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.goOffline();
		await addExpense(phone.page, group, { title: 'Unsent', amount: '5.00' });

		await phone.page.getByRole('button', { name: 'User menu' }).click();
		await phone.page.getByRole('menuitem', { name: 'Sign out' }).click();
		const warning = phone.page.getByRole('alertdialog', {
			name: 'Sign out with unsynced changes?'
		});
		await expect(warning).toContainText('1 unsynced change');
		await warning.getByRole('button', { name: 'Stay signed in' }).click();
		await expect(expenseLink(phone.page, 'Unsent')).toBeVisible();

		await phone.page.getByRole('button', { name: 'User menu' }).click();
		await phone.page.getByRole('menuitem', { name: 'Sign out' }).click();
		await warning.getByRole('button', { name: 'Discard and sign out' }).click();
		await expect(phone.page).toHaveURL(
			(u) => u.pathname === '/sign-in' || u.pathname === '/landing'
		);
		await expect
			.poll(() => phone.page.evaluate(async () => (await indexedDB.databases()).length))
			.toBe(0);
		await phone.context.setOffline(false);
		expect(await serverExpenses(owner, group.id)).toHaveLength(0);
	});
});
