import { createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './actions.js';

test.describe('deep link with an empty mirror', () => {
	for (const tab of ['expenses', 'balances', 'information', 'settings']) {
		test(`online: /groups/<id>/${tab} loads the group from the server, never the 404`, async ({
			device
		}) => {
			const owner = await createUser();
			const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
			const phone = await device(owner, { path: `/groups/${group.id}/${tab}` });

			await expect(phone.page.getByRole('heading', { name: group.name })).toBeVisible();
			expect(new URL(phone.page.url()).pathname).toBe(`/groups/${group.id}/${tab}`);
			await expect(phone.page.getByText('Page not found')).toHaveCount(0);
		});
	}

	test('online: a group the user is not in is a 404', async ({ device }) => {
		const owner = await createUser();
		const stranger = await createUser();
		const group = await createGroup(owner);
		const phone = await device(stranger);
		await phone.page.goto(`/groups/${group.id}/expenses`);
		await expect(phone.page.getByText('Page not found')).toBeVisible();
	});

	test('offline: says the group is not on the device yet instead of a 404', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();

		await phone.goOffline();
		await phone.evictStorage();
		await phone.restart(`/groups/${group.id}/expenses`);

		await expect(phone.page.getByText("This group isn't available right now")).toBeVisible();
		await expect(phone.page.getByText('Page not found')).toHaveCount(0);

		await phone.goOnline();
		await expect(phone.page.getByRole('heading', { name: group.name })).toBeVisible();
	});
});
