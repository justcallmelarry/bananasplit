import type { Page } from '@playwright/test';
import { createExpense, createGroup, createUser, scheduleDeletion, type TestUser } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './pages.js';

const card = (page: Page) => page.getByTestId('global-balance');
const currencyRow = (page: Page, code: string) =>
	card(page).locator(`[data-testid="global-balance-currency"][data-currency="${code}"]`);

/** Ada paid `amount` for herself and Bo, so Ada is owed half and Bo owes half. */
async function seed(
	owner: TestUser,
	name: string,
	currency: { symbol: string; code: string },
	amount: number,
	payer: 'Ada' | 'Bo' = 'Ada'
) {
	const group = await createGroup(owner, { name, participants: ['Ada', 'Bo'], currency });
	const id = (who: string) => group.participants.find((p) => p.name === who)!.id;
	await createExpense(owner, group, {
		title: 'Shared',
		amount,
		paidBy: id(payer),
		paidFor: [id('Ada'), id('Bo')]
	});
	return group;
}

test.describe('balance on each group of the list', () => {
	test('says what you owe or are owed in the group, and when it is settled up', async ({ as }) => {
		const owner = await createUser();
		await seed(owner, 'Trip', { symbol: '€', code: 'EUR' }, 3000);
		await seed(owner, 'Flat', { symbol: 'kr', code: 'SEK' }, 1000, 'Bo');
		await createGroup(owner, { name: 'Quiet', participants: ['Ada', 'Bo'] });

		const page = await as(owner);
		await page.goto('/groups');

		const balanceOf = (name: string) =>
			page.getByRole('listitem').filter({ hasText: name }).getByTestId('group-balance');
		await expect(balanceOf('Trip')).toContainText('+€15.00');
		await expect(balanceOf('Trip')).toContainText('You are owed');
		await expect(balanceOf('Flat')).toContainText('-');
		await expect(balanceOf('Flat')).toContainText('5.00');
		await expect(balanceOf('Flat')).toContainText('You owe');
		await expect(balanceOf('Quiet')).toHaveText('Settled up');
	});

	test('is not repeated above the expenses of the group, where each row has its own', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await seed(owner, 'Trip', { symbol: '€', code: 'EUR' }, 3000);
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /Shared/ })).toContainText('Your balance');
		await expect(page.getByText('You are owed', { exact: true })).toHaveCount(0);
		await expect(page.getByText("You're all settled up")).toHaveCount(0);
	});
});

test.describe('global balance card', () => {
	test('adds what is owed per currency, never across currencies, and opens to the groups', async ({
		as
	}) => {
		const owner = await createUser();
		const trip = await seed(owner, 'Trip', { symbol: '€', code: 'EUR' }, 3000);
		await seed(owner, 'Flat', { symbol: '€', code: 'EUR' }, 1000, 'Bo');
		await seed(owner, 'Road', { symbol: '$', code: 'USD' }, 800, 'Bo');

		const page = await as(owner);
		await page.goto('/groups');

		await expect(currencyRow(page, 'EUR')).toContainText('You are owed');
		await expect(currencyRow(page, 'EUR')).toContainText('+€10.00');
		await expect(currencyRow(page, 'EUR')).toContainText('2 groups');
		await expect(currencyRow(page, 'USD')).toContainText('You owe');
		await expect(currencyRow(page, 'USD')).toContainText('-$4.00');

		const groups = currencyRow(page, 'EUR').getByTestId('global-balance-group');
		await expect(groups.first()).toBeHidden();
		await currencyRow(page, 'EUR').getByTestId('global-balance-toggle').click();
		await expect(groups).toHaveCount(2);
		await expect(groups.first()).toContainText('Trip');
		await expect(groups.first()).toContainText('+€15.00');
		await expect(groups.last()).toContainText('Flat');
		await expect(groups.last()).toContainText('-€5.00');

		await groups.first().getByRole('link', { name: 'Trip' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${trip.id}/balances`);
	});

	test('follows the group once it was opened, and disappears when everything is settled', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await seed(owner, 'Trip', { symbol: '€', code: 'EUR' }, 3000);
		const bo = group.participants.find((p) => p.name === 'Bo')!.id;
		const ada = group.participants.find((p) => p.name === 'Ada')!.id;

		const page = await as(owner);
		await page.goto('/groups');
		await expect(currencyRow(page, 'EUR')).toContainText('+€15.00');

		await page.getByRole('link', { name: 'Trip' }).click();
		await page.getByRole('link', { name: 'Balances' }).click();
		await page.getByTestId('suggestions').getByRole('button', { name: 'Settle up' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Settle up' }).click();
		await expect(page.getByTestId('settled')).toBeVisible();
		expect(bo).not.toBe(ada);

		await page.goto('/groups');
		await expect(page.getByRole('link', { name: 'Trip' })).toBeVisible();
		await expect(card(page)).toHaveCount(0);
	});

	test('leaves out a group that is scheduled for deletion', async ({ as }) => {
		const owner = await createUser();
		await seed(owner, 'Keep', { symbol: '€', code: 'EUR' }, 2000);
		const doomed = await seed(owner, 'Doomed', { symbol: '€', code: 'EUR' }, 6000);
		await scheduleDeletion(owner, doomed.id);

		const page = await as(owner);
		await page.goto('/groups');
		await expect(currencyRow(page, 'EUR')).toContainText('+€10.00');
		await expect(currencyRow(page, 'EUR')).toContainText('1 group');
	});

	test('is not shown to someone without a balance', async ({ as }) => {
		const owner = await createUser();
		await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const page = await as(owner);
		await page.goto('/groups');
		await expect(page.getByRole('link', { name: /Group/ }).first()).toBeVisible();
		await expect(card(page)).toHaveCount(0);
	});
});
