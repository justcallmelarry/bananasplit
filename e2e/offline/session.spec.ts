import { accountOf, createGroup, createUser, serverExpenses, withPassword } from '../api.js';
import { expect, test } from './fixtures.js';
import { addExpense, expenseLink, openGroup } from './actions.js';
import { baseURL, PASSWORD } from '../env.js';
import { appLink, waitForMail } from '../mail.js';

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

	test('opening your own password reset link keeps the session and the unsent changes', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.goOffline();
		await addExpense(phone.page, group, { title: 'Unsent', amount: '5.00' });

		const newExpenses = /\/api\/bananasplit\/groups\/[^/]+\/expenses$/;
		await phone.page.route(newExpenses, (route) =>
			route.request().method() === 'POST' ? route.abort() : route.continue()
		);
		await phone.goOnline();

		await fetch(`${baseURL}/api/collections/users/request-password-reset`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email: owner.email })
		});
		const mail = await waitForMail(owner.email, /Reset/);
		const fresh = 'a-brand-new-password-1';
		await phone.page.goto(appLink(mail, 'confirm-password-reset'));
		await phone.page.getByLabel('New password', { exact: true }).fill(fresh);
		await phone.page.getByLabel('Confirm new password').fill(fresh);
		await phone.page.getByRole('button', { name: 'Change password' }).click();

		await expect(phone.page).toHaveURL((u) => u.pathname === '/groups');
		await expect(phone.page.getByText('You are still signed in on this device.')).toBeVisible();
		await expect(phone.page.getByRole('dialog', { name: 'Sign in again' })).toHaveCount(0);
		expect(await accountOf(owner.email, owner.password)).toBeNull();
		expect((await accountOf(owner.email, fresh))?.id).toBe(owner.id);

		await phone.page.unroute(newExpenses);
		await phone.page.getByRole('link', { name: group.name }).click();
		await expect(expenseLink(phone.page, 'Unsent')).toBeVisible();
		const renewed = await withPassword(owner, fresh);
		await expect
			.poll(async () => (await serverExpenses(renewed, group.id)).map((e) => e.title))
			.toEqual(['Unsent']);
	});
});
