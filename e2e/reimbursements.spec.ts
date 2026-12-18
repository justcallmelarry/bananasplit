import type { Page } from '@playwright/test';
import { createExpense, createGroup, createUser, serverExpenses } from './api.js';
import { expect, test } from './fixtures.js';
import { expenseMenu, openExpense } from './offline/actions.js';
import { openGroup, openSettings } from './pages.js';

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo', 'Cy'] });
	const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
	// Ada pays 30.00 for all three, and Bo pays 12.00 for Bo and Cy: Ada +20, Bo -4, Cy -16.
	await createExpense(owner, group, {
		title: 'Cabin',
		amount: 3000,
		paidBy: id('Ada'),
		paidFor: [id('Ada'), id('Bo'), id('Cy')]
	});
	await createExpense(owner, group, {
		title: 'Taxi',
		amount: 1200,
		paidBy: id('Bo'),
		paidFor: [id('Bo'), id('Cy')]
	});
	return { owner, group, id };
}

const rowOf = (page: Page, name: string) =>
	page
		.locator('section[aria-labelledby="balances-heading"] li')
		.filter({ hasText: new RegExp(`^${name}\\b`) });

async function openBalances(page: Page, group: { id: string; name: string }) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Balances' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/balances`);
}

const suggestions = (page: Page) => page.getByTestId('suggestions').getByRole('listitem');

test.describe('balances and settling up', () => {
	test('show who owes whom with the fewest payments, and settling each one zeroes the balances', async ({
		as
	}) => {
		const { owner, group, id } = await setup();
		const page = await as(owner);
		await openBalances(page, group);

		await expect(rowOf(page, 'Ada')).toContainText('is owed');
		await expect(rowOf(page, 'Ada')).toContainText('€20.00');
		await expect(rowOf(page, 'Bo')).toContainText('owes');
		await expect(rowOf(page, 'Bo')).toContainText('€4.00');
		await expect(rowOf(page, 'Cy')).toContainText('€16.00');

		await expect(suggestions(page)).toHaveCount(2);
		await expect(suggestions(page).filter({ hasText: 'Bo' })).toContainText('€4.00');
		await expect(suggestions(page).filter({ hasText: 'Cy' })).toContainText('€16.00');

		await suggestions(page)
			.filter({ hasText: 'Cy' })
			.getByRole('button', { name: 'Settle up' })
			.click();
		await expect(page.getByRole('alertdialog')).toContainText('Cy paid Ada €16.00');
		await page.getByRole('alertdialog').getByRole('button', { name: 'Settle up' }).click();
		await expect(suggestions(page)).toHaveCount(1);
		await expect(rowOf(page, 'Cy')).toContainText('settled up');
		await expect(rowOf(page, 'Ada')).toContainText('€4.00');

		await suggestions(page).first().getByRole('button', { name: 'Settle up' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Settle up' }).click();
		await expect(page.getByTestId('settled')).toBeVisible();
		for (const name of ['Ada', 'Bo', 'Cy'])
			await expect(rowOf(page, name)).toContainText('settled up');

		await expect
			.poll(async () => (await serverExpenses(owner, group.id)).filter((e) => e.is_reimbursement))
			.toHaveLength(2);
		const payments = (await serverExpenses(owner, group.id)).filter((e) => e.is_reimbursement);
		expect(payments.map((e) => [e.paid_by, e.paidFor[0].participant, e.amount]).sort()).toEqual(
			[
				[id('Bo'), id('Ada'), 400],
				[id('Cy'), id('Ada'), 1600]
			].sort()
		);
	});

	test('a reviewed payment opens the form filled in, and a smaller amount leaves a remainder', async ({
		as
	}) => {
		const { owner, group, id } = await setup();
		const page = await as(owner);
		await openBalances(page, group);

		await suggestions(page).filter({ hasText: 'Cy' }).getByRole('link', { name: 'Review' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
		await expect(page.getByLabel('This is a reimbursement')).toBeChecked();
		await expect(page.getByRole('textbox', { name: 'Amount', exact: true })).toHaveValue('16.00');

		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('10.00');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await page.getByRole('link', { name: 'Balances' }).click();
		await expect(rowOf(page, 'Cy')).toContainText('€6.00');
		await expect(rowOf(page, 'Ada')).toContainText('€10.00');
		await expect(suggestions(page)).toHaveCount(2);

		const [payment] = (await serverExpenses(owner, group.id)).filter((e) => e.is_reimbursement);
		expect(payment).toMatchObject({ amount: 1000, paid_by: id('Cy') });
		expect(payment.paidFor).toEqual([
			expect.objectContaining({ participant: id('Ada'), amount: 1000 })
		]);
	});

	test('a deleted reimbursement brings the debt back', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openBalances(page, group);
		await suggestions(page)
			.filter({ hasText: 'Bo' })
			.getByRole('button', { name: 'Settle up' })
			.click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Settle up' }).click();
		await expect(rowOf(page, 'Bo')).toContainText('settled up');

		await page.getByRole('link', { name: 'Expenses' }).click();
		await openExpense(page, 'Reimbursement');
		await expenseMenu(page, 'Delete');
		await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await page.getByRole('link', { name: 'Balances' }).click();
		await expect(rowOf(page, 'Bo')).toContainText('€4.00');
	});

	test('copies the balances and payments as text for a chat', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
		await openBalances(page, group);
		await page.getByRole('button', { name: 'Copy as text' }).click();
		await expect(page.getByText('Balances copied')).toBeVisible();
		const text = await page.evaluate(() => navigator.clipboard.readText());
		const lines = text.replace(/[\u00a0\u202f]/g, ' ').split('\n');
		expect(lines.slice(-2)).toEqual(['', new URL(`/groups/${group.id}/balances`, page.url()).href]);
		lines.splice(-2);
		expect(lines.slice(0, 6)).toEqual([
			`${group.name}: balances`,
			'Ada is owed €20.00',
			'Bo owes €4.00',
			'Cy owes €16.00',
			'',
			'Suggested reimbursements:'
		]);
		// In the order the page lists them, which depends on the order the expenses arrived.
		expect(lines.slice(6).sort()).toEqual(['Bo pays Ada €4.00', 'Cy pays Ada €16.00']);
	});

	test('the info button explains the fewest payments, with the amount in the group currency', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openBalances(page, group);
		const info = page.getByRole('button', { name: 'How are these worked out?' });
		const note = page.getByTestId('suggestions-explained');
		await info.hover();
		await expect(note).toBeVisible();
		await page.mouse.move(0, 0);
		await expect(note).toBeHidden();
		await info.click();
		await expect(note).toContainText('never shared an expense');
		await expect(note).toContainText('Ada paid €10.00 for Bo');
		await expect(note).toContainText('fewest payments that settle everyone');
		await page.keyboard.press('Escape');
		await expect(note).toBeHidden();
	});

	test('a group can show unsimplified debts instead of the fewest payments', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openSettings(page, group);
		await page.getByRole('button', { name: 'About switching' }).click();
		await expect(page.getByText('Switching changes only the suggested payments')).toBeVisible();
		await page.keyboard.press('Escape');
		const toggle = page.getByRole('switch', { name: 'Unsimplified debts' });
		await expect(toggle).not.toBeChecked();
		await toggle.click();
		await expect(page.getByText('Setting saved')).toBeVisible();
		await expect(toggle).toBeChecked();

		await page.getByRole('link', { name: 'Balances' }).click();
		await expect(page.getByTestId('suggestions-hint')).toContainText('Unsimplified debts');
		await page.getByRole('button', { name: 'How are these worked out?' }).click();
		await expect(page.getByTestId('suggestions-explained')).toContainText(
			'This group shows unsimplified debts'
		);
		await page.keyboard.press('Escape');
		await expect(rowOf(page, 'Ada')).toContainText('€20.00');
		const pair = (from: string, to: string) =>
			suggestions(page).filter({ hasText: new RegExp(`^${from}\\s*pays\\s*${to}`) });
		await expect(suggestions(page)).toHaveCount(3);
		await expect(pair('Bo', 'Ada')).toContainText('€10.00');
		await expect(pair('Cy', 'Ada')).toContainText('€10.00');
		await expect(pair('Cy', 'Bo')).toContainText('€6.00');

		await pair('Cy', 'Bo').getByRole('button', { name: 'Settle up' }).click();
		await page.getByRole('alertdialog').getByRole('button', { name: 'Settle up' }).click();
		await expect(suggestions(page)).toHaveCount(2);
		await expect(pair('Cy', 'Ada')).toContainText('€10.00');
	});

	test('with nothing to settle, the balances say so', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const me = group.participants[0].id;
		await createExpense(owner, group, { title: 'Solo', paidBy: me, paidFor: [me] });
		const page = await as(owner);
		await openBalances(page, group);
		await expect(page.getByTestId('settled')).toBeVisible();
		await expect(rowOf(page, 'Ada')).toContainText('settled up');
	});
});
