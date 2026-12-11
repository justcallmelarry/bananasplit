import { accountOf, createUser } from '../api.js';
import { expect, test } from './fixtures.js';

test.describe('language while offline', () => {
	test('a language that was never opened can still be chosen, and the choice syncs later', async ({
		device
	}) => {
		const user = await createUser();
		const phone = await device(user);
		await phone.page.goto('/groups');
		await phone.installed();
		await phone.goOffline();

		await phone.page.getByTestId('locale-switcher').click();
		await phone.page.getByRole('option', { name: 'Suomi' }).click();
		await expect(phone.page.getByRole('link', { name: 'Ryhmät' })).toBeVisible();
		await phone.restart('/groups');
		await expect(phone.page.getByRole('link', { name: 'Ryhmät' })).toBeVisible();

		await phone.goOnline();
		await expect.poll(async () => (await accountOf(user.email, user.password))?.locale).toBe('fi');
	});
});
