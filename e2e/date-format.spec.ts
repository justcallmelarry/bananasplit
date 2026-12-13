import type { Page } from '@playwright/test';
import { accountOf, createExpense, createGroup, createUser, serverExpenses } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './pages.js';

async function choose(page: Page, select: 'date-short' | 'date-long', option: string) {
	await page.getByTestId(select).click();
	await page.getByRole('option', { name: option, exact: true }).click();
}

async function seed() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	const [ada, bo] = ['Ada', 'Bo'].map((n) => group.participants.find((p) => p.name === n)!.id);
	await createExpense(owner, group, {
		title: 'Dinner',
		amount: 4000,
		paidBy: ada,
		paidFor: [ada, bo],
		expenseDate: '2026-03-02'
	});
	return { owner, group };
}

test.describe('date formats', () => {
	test('a new account writes dates as YYYY-MM-DD, and the regional format reaches the account', async ({
		as
	}) => {
		const { owner, group } = await seed();
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByText('2026-03-02')).toBeVisible();
		await expect(page.getByText('Mar 2, 2026')).toHaveCount(0);

		await page.goto('/account');
		await page.getByTestId('date-long').click();
		await page.getByTestId('date-long-regional').click();
		await expect(page.getByTestId('format-preview-long-date')).toContainText('Mar 12, 2026');

		await openGroup(page, group);
		await expect(page.getByText('Mar 2, 2026')).toBeVisible();

		await expect
			.poll(async () => (await accountOf(owner.email, owner.password))?.date_long)
			.toBe('');
	});

	test('the expense date field is written and read in the short format', async ({ as }) => {
		const { owner, group } = await seed();
		const page = await as(owner);
		await page.goto('/account');
		await choose(page, 'date-short', '13/12/2026');
		await expect(page.getByTestId('format-preview-date')).toContainText('12/03/2026');

		await openGroup(page, group);
		await page.getByRole('link', { name: 'Add expense' }).first().click();
		const date = page.getByLabel('Date');
		await expect(date).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);

		await expect(page.getByLabel('Title')).toBeFocused();
		await page.getByLabel('Title').fill('Taxi');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('12');
		await date.fill('13/12/2026');
		await date.blur();
		await expect(date).toHaveValue('13/12/2026');
		await page.getByRole('button', { name: 'Add expense' }).click();

		await expect
			.poll(async () => (await serverExpenses(owner, group.id)).map((e) => e.expense_date))
			.toContain('2026-12-13');
	});

	test('a date typed as YYYY-MM-DD is read whatever the format is, and a wrong one is refused', async ({
		as
	}) => {
		const { owner, group } = await seed();
		const page = await as(owner);
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Add expense' }).first().click();
		const date = page.getByLabel('Date');

		await expect(page.getByLabel('Title')).toBeFocused();
		await page.getByLabel('Title').fill('Taxi');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('12');
		await date.fill('2026-02-31');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByText('Enter a valid date.')).toBeVisible();

		await date.fill('2026-05-06');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect
			.poll(async () => (await serverExpenses(owner, group.id)).map((e) => e.expense_date))
			.toContain('2026-05-06');
	});

	test('the calendar picks a date into the field, in the default YYYY-MM-DD', async ({ as }) => {
		const { owner, group } = await seed();
		const page = await as(owner);

		await openGroup(page, group);
		await page.getByRole('link', { name: 'Add expense' }).first().click();
		await page.getByRole('button', { name: 'Open calendar' }).click();
		await page.getByRole('gridcell').getByText('15', { exact: true }).first().click();
		await expect(page.getByLabel('Date')).toHaveValue(/^\d{4}-\d{2}-15$/);
	});
});
