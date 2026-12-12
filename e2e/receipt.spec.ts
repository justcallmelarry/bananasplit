import type { Page } from '@playwright/test';
import { createGroup, createUser, serverDocuments, serverExpenses } from './api.js';
import { expect, test } from './fixtures.js';
import { picture } from './images.js';
import { openGroup } from './pages.js';

// e2e/openai-stub.ts picks its answer from the width of the picture: 13 has nothing on it, 14
// makes the provider fail, any other is a receipt.
const NOTHING_ON_IT = 13;
const PROVIDER_FAILS = 14;

const readFrom = (page: Page, name: string, width?: number) =>
	page.getByTestId('receipt-input').setInputFiles(picture(name, width, 10));

test.describe('create an expense from a receipt photo', () => {
	test('opens the form filled in with the picture attached, and saves what the person confirms', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const page = await as(owner);
		await openGroup(page, group);

		await expect(page.getByTestId('create-from-receipt')).toBeEnabled();
		await readFrom(page, 'receipt.png', 40);

		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
		await expect(page.getByLabel('Title')).toHaveValue('K-Market Kamppi');
		await expect(page.getByRole('textbox', { name: 'Amount', exact: true })).toHaveValue('23.45');
		await expect(page.getByRole('combobox', { name: 'Category' })).toContainText('Groceries');
		await expect(
			page.getByText('Filled in from your receipt. Check it before you save.')
		).toBeVisible();
		await expect(page.getByTestId('documents').getByRole('img')).toHaveCount(1);

		await page.getByLabel('Title').fill('K-Market Kamppi, weekly shop');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(1);
		const [expense] = await serverExpenses(owner, group.id);
		expect(expense).toMatchObject({
			title: 'K-Market Kamppi, weekly shop',
			amount: 2345,
			expense_date: '2026-03-04'
		});
		const stored = await serverDocuments(owner, group.id);
		expect(stored).toHaveLength(1);
		expect(stored[0].expense).toBe(expense.id);
	});

	test('says so when nothing could be read, and leaves no picture behind', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openGroup(page, group);

		await readFrom(page, 'blank.png', NOTHING_ON_IT);
		await expect(page.getByText('Nothing could be read from this receipt.')).toBeVisible();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect.poll(async () => (await serverDocuments(owner, group.id)).length).toBe(0);
	});

	test('says so when the provider is down', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openGroup(page, group);

		await readFrom(page, 'down.png', PROVIDER_FAILS);
		await expect(page.getByText("Reading receipts isn't available right now.")).toBeVisible();
		await expect.poll(async () => (await serverDocuments(owner, group.id)).length).toBe(0);
	});
});
