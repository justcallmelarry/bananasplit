import { createExpense, createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { addExpense, openGroup } from './actions.js';

test.describe('global balance without a connection', () => {
	test('shows the server’s figure for a group never opened, and follows a waiting change in an opened one', async ({
		device
	}) => {
		const owner = await createUser();
		const opened = await createGroup(owner, { name: 'Camping', participants: [owner.name, 'Pat'] });
		const unopened = await createGroup(owner, {
			name: 'Cabin',
			participants: [owner.name, 'Pat']
		});
		for (const group of [opened, unopened]) {
			const me = group.participants.find((p) => p.user)!.id;
			const pat = group.participants.find((p) => p.name === 'Pat')!.id;
			await createExpense(owner, group, {
				title: 'Dinner',
				amount: 4000,
				paidBy: me,
				paidFor: [me, pat]
			});
		}

		const phone = await device(owner);
		const page = phone.page;
		const balance = page.getByTestId('global-balance-currency').first();
		await expect(balance).toContainText('+€40.00');
		await openGroup(page, opened);
		await phone.installed();

		await phone.goOffline();
		await page.getByRole('link', { name: 'Groups', exact: true }).click();
		await expect(balance).toContainText('+€40.00');

		await openGroup(page, opened);
		await addExpense(page, opened, { title: 'Taxi', amount: '10.00', paidBy: 'Pat' });
		await page.getByRole('link', { name: 'Groups', exact: true }).click();
		await expect(balance).toContainText('+€35.00');

		await balance.getByTestId('global-balance-toggle').click();
		await expect(page.getByTestId('global-balance-group')).toHaveCount(2);
	});
});
