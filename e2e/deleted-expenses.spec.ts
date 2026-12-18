import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	deletedServerExpenses,
	serverExpenses
} from './api.js';
import { expect, test } from './fixtures.js';
import { deleteExpense, expenseLink } from './offline/actions.js';
import { openGroup } from './pages.js';

// Soft-deleted expenses (bananasplit#177): out of the balances at once, listed under Deleted,
// restorable by any member until they are removed for good.

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
	await createExpense(owner, group, {
		title: 'Cabin',
		amount: 3000,
		paidBy: id('Ada'),
		paidFor: [id('Ada'), id('Bo')]
	});
	await createExpense(owner, group, {
		title: 'Taxi',
		amount: 1000,
		paidBy: id('Bo'),
		paidFor: [id('Ada'), id('Bo')]
	});
	return { owner, group };
}

const deletedSection = (page: Page) => page.getByTestId('deleted-expenses');
const deletedTab = (page: Page) => page.getByRole('tab', { name: /^Deleted/ });

async function balanceOf(page: Page, group: { id: string }, name: string) {
	await page.getByRole('link', { name: 'Balances' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/balances`);
	return page
		.locator('section[aria-labelledby="balances-heading"] li')
		.filter({ hasText: new RegExp(`^${name}\\b`) });
}

test.describe('deleted expenses', () => {
	test('leave the balances, wait under Deleted and come back when restored', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);

		await deleteExpense(page, group, 'Taxi');
		await expect.poll(async () => (await deletedServerExpenses(owner, group.id)).length).toBe(1);
		expect((await serverExpenses(owner, group.id)).map((e) => e.title)).toEqual(['Cabin']);

		await expect(deletedSection(page)).toBeHidden();
		await deletedTab(page).click();
		await expect(page).toHaveURL((u) => u.searchParams.get('view') === 'deleted');
		await expect(deletedSection(page).getByTestId('deleted-expense')).toContainText('Taxi');
		await expect(deletedSection(page)).toContainText('Removed for good on');
		await expect(expenseLink(page, 'Cabin')).toBeHidden();

		await expect(await balanceOf(page, group, 'Ada')).toContainText('€15.00');

		await page.getByRole('link', { name: 'Expenses' }).click();
		await deletedTab(page).click();
		await deletedSection(page).getByRole('link', { name: /Taxi/ }).click();
		await expect(page.getByTestId('deleted-note')).toContainText('removed for good on');
		await expect(page.getByTestId('expense-view-edit')).toHaveCount(0);
		await expect(page.getByTestId('expense-view-duplicate')).toBeVisible();

		await page.getByRole('link', { name: 'Back' }).click();
		await expect(deletedTab(page)).toHaveAttribute('aria-selected', 'true');
		await page.reload();
		await expect(deletedTab(page)).toHaveAttribute('aria-selected', 'true');
		await deletedSection(page).getByRole('link', { name: /Taxi/ }).click();

		await page.getByTestId('expense-view-restore').click();
		await expect(page.getByTestId('deleted-note')).toHaveCount(0);
		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(2);
		await expect(page.getByTestId('expense-view-edit')).toBeVisible();

		await expect(await balanceOf(page, group, 'Ada')).toContainText('€10.00');
		await page.getByRole('link', { name: 'Expenses' }).click();
		await expect(expenseLink(page, 'Taxi')).toBeVisible();
		await expect(deletedTab(page)).toHaveCount(0);
	});

	test('are restored from the Deleted tab, and a delete is undone from its toast', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await deleteExpense(page, group, 'Cabin');
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect(expenseLink(page, 'Cabin')).toBeVisible();
		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(2);

		await deleteExpense(page, group, 'Cabin');
		await expect.poll(async () => (await deletedServerExpenses(owner, group.id)).length).toBe(1);
		await page.reload();
		await deletedTab(page).click();
		await deletedSection(page).getByRole('button', { name: 'Restore Cabin' }).click();
		await expect(deletedSection(page)).toContainText('No deleted expenses.');
		await expect(deletedTab(page)).toHaveText('Deleted (0)');
		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(2);

		await page.getByRole('tab', { name: 'Expenses' }).click();
		await expect(expenseLink(page, 'Cabin')).toBeVisible();
		await expect(deletedTab(page)).toHaveCount(0);
	});

	test('cannot be edited, but can be duplicated', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await deleteExpense(page, group, 'Taxi');
		await expect.poll(async () => (await deletedServerExpenses(owner, group.id)).length).toBe(1);
		const [taxi] = await deletedServerExpenses(owner, group.id);

		await page.goto(`/groups/${group.id}/expenses/${taxi.id}/edit`);
		await expect(page.getByTestId('deleted-locked')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);

		await page.goto(`/groups/${group.id}/expenses/${taxi.id}`);
		await page.getByTestId('expense-view-duplicate').click();
		await expect(page).toHaveURL((u) => u.pathname.endsWith('/expenses/create'));
		await expect(page.getByLabel('Title')).toHaveValue('Taxi');
	});
});
