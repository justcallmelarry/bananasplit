import type { Page } from '@playwright/test';
import { createExpense, createGroup, createUser } from './api.js';
import { expect, test } from './fixtures.js';
import { editFromList } from './offline/actions.js';
import { openGroup } from './pages.js';

const category = (page: Page) => page.getByRole('combobox', { name: 'Category' });
const note = (page: Page) => page.getByText('Suggested from earlier expenses');

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	const ada = group.participants.find((p) => p.name === 'Ada')!.id;
	const history: [string, string][] = [
		['Lidl Kamppi', 'food-and-drink.groceries'],
		['Lidl Pasila', 'food-and-drink.groceries'],
		['Ravintola Savoy', 'food-and-drink.dining-out'],
		['Finnkino', 'entertainment.movies']
	];
	for (const [title, key] of history)
		await createExpense(owner, group, {
			title,
			paidBy: ada,
			paidFor: [ada],
			category: key
		});
	return { owner, group };
}

async function openCreate(page: Page, group: { id: string; name: string }) {
	await openGroup(page, group);
	await expect(page.getByRole('link', { name: /Finnkino/ })).toBeVisible();
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
}

test.describe('category suggestion from earlier expenses', () => {
	test('fills the category from a store seen before and follows the title', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);
		await expect(category(page)).toContainText('No category');

		await page.getByLabel('Title').fill('LIDL Sörnäinen');
		await expect(category(page)).toContainText('Groceries');
		await expect(note(page)).toBeVisible();
		await expect(page.getByTestId('category-suggested')).toHaveAttribute('role', 'status');
		await expect(category(page)).toHaveClass(/ring-2/);
		await expect(category(page)).toHaveAttribute('aria-describedby', /expense-category-suggested/);

		await page.getByLabel('Title').fill('Finnkino Tennispalatsi');
		await expect(category(page)).toContainText('Movies');

		await page.getByLabel('Title').fill('Birthday present');
		await expect(category(page)).toContainText('No category');
		await expect(note(page)).toHaveCount(0);
		await expect(category(page)).not.toHaveClass(/ring-2/);
	});

	test('never replaces a category the user chose', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await page.getByRole('combobox', { name: 'Category' }).click();
		await page.getByRole('option', { name: 'Dining Out', exact: true }).last().click();
		await page.getByLabel('Title').fill('Lidl lunch');
		await expect(category(page)).toContainText('Dining Out');
		await expect(note(page)).toHaveCount(0);
	});

	test('a suggestion the user then changes becomes theirs, and the expense is saved with it', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Lidl Itis');
		await expect(category(page)).toContainText('Groceries');
		await page.getByRole('combobox', { name: 'Category' }).click();
		await page.getByRole('option', { name: 'Dining Out', exact: true }).last().click();
		await expect(note(page)).toHaveCount(0);
		await page.getByLabel('Title').fill('Lidl Sello');
		await expect(category(page)).toContainText('Dining Out');

		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('12.00');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByRole('link', { name: /Lidl Sello/ })).toBeVisible();
		await editFromList(page, 'Lidl Sello');
		await expect(category(page)).toContainText('Dining Out');
	});

	test('leaves an expense that already has a category alone when its title changes', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await editFromList(page, 'Ravintola Savoy');
		await expect(category(page)).toContainText('Dining Out');
		await page.getByLabel('Title').fill('Lidl Savoy');
		await expect(category(page)).toContainText('Dining Out');
		await expect(note(page)).toHaveCount(0);
	});
});

test.describe('frequently used categories', () => {
	const options = (page: Page) =>
		page
			.getByTestId('frequent-categories')
			.getByRole('option')
			.allTextContents()
			.then((names) => names.map((name) => name.trim()));

	test('a group with history lists its top categories first, and they stay in their groups too', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await category(page).click();
		const frequent = page.getByTestId('frequent-categories');
		await expect(frequent.getByText('Frequently used')).toBeVisible();
		expect((await options(page))[0]).toBe('Groceries');
		expect((await options(page)).sort()).toEqual(['Dining Out', 'Groceries', 'Movies']);
		await expect(page.getByRole('option', { name: 'Groceries' })).toHaveCount(2);

		await frequent.getByRole('option', { name: 'Movies' }).click();
		await expect(category(page)).toContainText('Movies');
	});

	test('a new group shows no extra section', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const page = await as(owner);
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Add expense' }).first().click();
		await category(page).click();
		await expect(page.getByRole('option', { name: 'Groceries' })).toHaveCount(1);
		await expect(page.getByTestId('frequent-categories')).toHaveCount(0);
	});
});

test.describe('searching the categories', () => {
	test('typing narrows the list by category or group name, and a hit can be chosen with the keyboard', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await category(page).click();
		const search = page.getByPlaceholder('Search categories');
		await expect(search).toBeFocused();

		await search.fill('tax');
		await expect(page.getByRole('option', { name: 'Taxi' })).toBeVisible();
		await expect(page.getByRole('option', { name: 'Groceries' })).toHaveCount(0);
		await expect(page.getByTestId('frequent-categories')).toHaveCount(0);

		await search.fill('entertain');
		await expect(page.getByRole('option', { name: 'Movies' })).toBeVisible();
		await expect(page.getByRole('option', { name: 'Taxi' })).toHaveCount(0);

		await search.fill('zzzz');
		await expect(page.getByText('No category found.')).toBeVisible();

		await search.fill('rent');
		await page.keyboard.press('Enter');
		await expect(category(page)).toContainText('Rent');
		await expect(page.getByPlaceholder('Search categories')).toHaveCount(0);
	});

	test('a search starts empty each time the list is opened', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await category(page).click();
		await page.getByPlaceholder('Search categories').fill('taxi');
		await page.keyboard.press('Escape');
		await category(page).click();
		await expect(page.getByPlaceholder('Search categories')).toHaveValue('');
		await expect(page.getByTestId('frequent-categories')).toBeVisible();
	});
});
