import { createExpense, createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './actions.js';

test.describe('category suggestion without a connection', () => {
	test('works from the expenses on the device', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const me = group.participants.find((p) => p.user)!.id;
		await createExpense(owner, group, {
			title: 'Lidl Kamppi',
			paidBy: me,
			paidFor: [me],
			category: 'food-and-drink.groceries'
		});
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await expect(phone.page.getByRole('link', { name: /Lidl Kamppi/ })).toBeVisible();
		await phone.installed();
		await openGroup(phone.page, group);

		await phone.goOffline();
		await phone.page.getByRole('link', { name: 'Add expense' }).first().click();
		await expect(phone.page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
		await phone.page.getByLabel('Title').fill('Lidl Pasila');
		await expect(phone.page.getByText('Suggested from earlier expenses')).toBeVisible();
		await expect(phone.page.getByRole('combobox', { name: 'Category' })).toContainText('Groceries');
		await expect(phone.page.getByText('Suggested from earlier expenses')).toBeVisible();
	});
});
