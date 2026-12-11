import { createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './actions.js';

test.describe('cold offline start', () => {
	test('a closed app opens offline with its data, deep links and an app 404', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();

		await phone.goOffline();
		await phone.restart('/');
		const page = phone.page;

		await expect(page).toHaveURL((u) => u.pathname === '/groups');
		await expect(page.getByRole('link', { name: group.name })).toBeVisible();

		await page.goto('/landing');
		await expect(
			page.getByRole('heading', { name: 'Share expenses with friends and family' })
		).toBeVisible();

		await page.goto(`/groups/${group.id}/balances`);
		await expect(page.getByRole('heading', { name: group.name })).toBeVisible();

		await page.goto('/no/such/page');
		await expect(page.getByText('Page not found')).toBeVisible();
	});
});
