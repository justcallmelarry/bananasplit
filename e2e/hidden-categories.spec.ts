import type { Page } from '@playwright/test';
import { createExpense, createGroup, createUser } from './api.js';
import { expect, test } from './fixtures.js';
import { editFromList } from './offline/actions.js';
import { openGroup, openSettings } from './pages.js';

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	const ada = group.participants.find((p) => p.name === 'Ada')!.id;
	const add = (title: string, category: string) =>
		createExpense(owner, group, { title, paidBy: ada, paidFor: [ada], category });
	for (const title of ['Lidl Kamppi', 'Lidl Pasila', 'Lidl Itis']) {
		await add(title, 'food-and-drink.groceries');
	}
	await add('Taxi home', 'transportation.taxi');
	return { owner, group };
}

async function hide(page: Page, group: { id: string; name: string }, ...names: string[]) {
	await openSettings(page, group);
	await page.getByTestId('categories-section').locator('summary').click();
	for (const name of names) await page.getByRole('switch', { name, exact: true }).click();
	await page.getByTestId('categories-save').click();
	await expect(page.getByText('Categories saved')).toBeVisible();
}

const category = (page: Page) => page.getByRole('combobox', { name: 'Category' });

async function openCreate(page: Page, group: { id: string; name: string }) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
	await expect(page.getByLabel('Title')).toBeFocused();
}

test.describe('hiding categories a group does not use', () => {
	test('a hidden category is gone from a new expense, and is never suggested or listed as frequent', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await hide(page, group, 'Groceries', 'Taxi');
		await expect(page.getByTestId('categories-section')).toContainText('2 categories are hidden');

		await openCreate(page, group);
		await page.getByLabel('Title').fill('Lidl Sörnäinen');
		await page.waitForTimeout(700);
		await expect(category(page)).toContainText('No category');

		await category(page).click();
		await expect(page.getByRole('option', { name: 'Dining Out', exact: true })).toBeVisible();
		await expect(page.getByRole('option', { name: 'Groceries', exact: true })).toHaveCount(0);
		await expect(page.getByRole('option', { name: 'Taxi', exact: true })).toHaveCount(0);
		await expect(page.getByTestId('frequent-categories')).toHaveCount(0);
		await page.getByPlaceholder('Search categories').fill('grocer');
		await expect(page.getByText('No category found.')).toBeVisible();
	});

	test('an expense that already has a hidden category keeps it, in the form and the list', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await hide(page, group, 'Groceries');

		await openGroup(page, group);
		await editFromList(page, 'Lidl Kamppi');
		await expect(category(page)).toContainText('Groceries');
		await category(page).click();
		await expect(page.getByRole('option', { name: 'Groceries', exact: true })).toHaveCount(1);
	});

	test('Show all brings every category back, and General cannot be hidden', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await hide(page, group, 'Groceries');

		await page.getByTestId('categories-show-all').click();
		await page.getByTestId('categories-save').click();
		await expect(page.getByTestId('categories-section')).toContainText('All categories are shown');
		await expect(page.getByRole('switch', { name: /^General/ })).toBeDisabled();
		await expect(page.getByRole('switch', { name: /^General/ })).toBeChecked();

		await openCreate(page, group);
		await category(page).click();
		await expect(page.getByRole('option', { name: 'Groceries', exact: true })).toHaveCount(2);
	});

	test('is shared by the members of the group', async ({ as }) => {
		const { owner, group } = await setup();
		const first = await as(owner);
		await hide(first, group, 'Dining Out');

		const second = await as(owner);
		await openCreate(second, group);
		await category(second).click();
		await expect(second.getByRole('option', { name: 'Dining Out', exact: true })).toHaveCount(0);
	});
});
