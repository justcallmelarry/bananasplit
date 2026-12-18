import type { Page } from '@playwright/test';
import { createExpense, createGroup, createUser, dateOffset, serverExpenses } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup, openRecurring, recurringLink, seriesAction, seriesRows } from './pages.js';
import { editFromList, expenseLink, fillExpense } from './offline/actions.js';

const rowOf = (page: Page, title: string) => seriesRows(page).filter({ hasText: title });
const filter = (page: Page, name: string) => page.getByTestId(`filter-${name}`);

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	const ada = group.participants.find((p) => p.name === 'Ada')!.id;
	const bo = group.participants.find((p) => p.name === 'Bo')!.id;
	return { owner, group, ada, bo };
}

test.describe('recurring expenses', () => {
	test('the recurrence control sits in the collapsed Advanced section and starts a series', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Add expense' }).first().click();

		const trigger = page.getByTestId('advanced-trigger');
		await expect(trigger).toHaveAttribute('aria-expanded', 'false');
		await expect(page.getByRole('combobox', { name: 'Repeat' })).toBeHidden();
		await expect(page.getByTestId('advanced-dot')).toHaveCount(0);

		await fillExpense(page, { title: 'Rent', amount: '800' });
		await trigger.click();
		await expect(trigger).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByTestId('next-occurrence')).toHaveCount(0);
		await page.getByRole('combobox', { name: 'Repeat' }).click();
		await page.getByRole('option', { name: 'Monthly' }).click();
		await expect(page.getByTestId('next-occurrence')).toContainText('Next expense on');

		await trigger.click();
		await expect(page.getByTestId('advanced-dot')).toBeVisible();

		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page, 'Rent')).toBeVisible();

		await expect
			.poll(async () =>
				(await serverExpenses(owner, group.id)).map((e) => e.series).filter(Boolean)
			)
			.toHaveLength(1);
		await recurringLink(page, group).click();
		await expect(rowOf(page, 'Rent')).toBeVisible();
		await expect(rowOf(page, 'Rent').getByTestId('series-status')).toHaveAttribute(
			'data-status',
			'active'
		);
	});

	test('an expense without a recurrence has no dot, and an edited recurring one opens expanded', async ({
		as
	}) => {
		const { owner, group, ada } = await setup();
		await createExpense(owner, group, {
			title: 'Gym',
			paidBy: ada,
			paidFor: [ada],
			recurrence: { rule: 'MONTHLY' },
			expenseDate: dateOffset(0)
		});
		const page = await as(owner);
		await openGroup(page, group);
		await editFromList(page, 'Gym');
		await expect(page.getByTestId('advanced-trigger')).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByRole('combobox', { name: 'Repeat' })).toContainText('Monthly');
	});

	test('ends on a last date, shown in the form and on the list (bananasplit#164)', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Add expense' }).first().click();
		await fillExpense(page, { title: 'Course', amount: '90' });
		const date = page.getByLabel('Date', { exact: true });
		await date.fill('2027-01-04');
		await date.blur();
		await page.getByTestId('advanced-trigger').click();
		await page.getByRole('combobox', { name: 'Repeat' }).click();
		await page.getByRole('option', { name: 'Weekly' }).click();

		const last = page.getByLabel('Last date (optional)');
		await last.fill('2027-01-10');
		await last.blur();
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByText('Choose a date on or after the next expense.')).toBeVisible();
		await expect(last).toBeFocused();

		await last.fill('2027-01-25');
		await last.blur();
		await expect(page.getByTestId('recurrence-remaining')).toContainText('3 more after this one');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page, 'Course')).toBeVisible();

		await recurringLink(page, group).click();
		await filter(page, 'all').click();
		await expect(rowOf(page, 'Course').getByTestId('series-end')).toContainText('Ends on');

		await page.goto(`/groups/${group.id}/expenses`);
		await editFromList(page, 'Course');
		await expect(last).not.toHaveValue('');

		await page.getByRole('button', { name: 'Clear date' }).click();
		await expect(last).toHaveValue('');
		await expect(last).toHaveAttribute('placeholder', 'No last date');
		await expect(page.getByRole('button', { name: 'Clear date' })).toHaveCount(0);
		await expect(page.getByTestId('recurrence-remaining')).toHaveCount(0);
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await recurringLink(page, group).click();
		await filter(page, 'all').click();
		await expect(rowOf(page, 'Course')).toBeVisible();
		await expect(rowOf(page, 'Course').getByTestId('series-end')).toHaveCount(0);
	});

	test('lists series by status and pauses, resumes and stops them', async ({ as }) => {
		const { owner, group, ada, bo } = await setup();
		for (const title of ['Rent', 'Netflix', 'Gym'])
			await createExpense(owner, group, {
				title,
				amount: 1000,
				paidBy: ada,
				paidFor: [ada, bo],
				expenseDate: dateOffset(0),
				recurrence: { rule: 'MONTHLY' }
			});
		const page = await as(owner);
		await openRecurring(page, group);

		await expect(seriesRows(page)).toHaveCount(3);
		await expect(filter(page, 'active')).toContainText('3');
		await expect(filter(page, 'paused')).toContainText('0');

		await seriesAction(page, 'Netflix', 'Pause');
		await expect(page.getByText('Netflix is paused')).toBeVisible();
		await expect(seriesRows(page)).toHaveCount(2);
		await expect(filter(page, 'paused')).toContainText('1');

		await filter(page, 'paused').click();
		await expect(filter(page, 'paused')).toHaveAttribute('aria-pressed', 'true');
		await expect(seriesRows(page)).toHaveCount(1);
		await expect(rowOf(page, 'Netflix').getByTestId('series-status')).toHaveAttribute(
			'data-status',
			'paused'
		);

		await seriesAction(page, 'Netflix', 'Resume');
		await expect(page.getByText('Netflix is active again')).toBeVisible();
		await expect(page.getByText('Nothing is paused')).toBeVisible();

		await filter(page, 'active').click();
		await seriesAction(page, 'Gym', 'Stop for good');
		await expect(page.getByRole('alertdialog')).toContainText('Stop Gym for good?');
		await page.getByRole('alertdialog').getByRole('button', { name: 'Stop for good' }).click();
		await expect(page.getByText('Gym was stopped')).toBeVisible();
		await expect(seriesRows(page)).toHaveCount(2);

		await filter(page, 'ended').click();
		await expect(seriesRows(page)).toHaveCount(1);
		await expect(rowOf(page, 'Gym').getByTestId('series-status')).toHaveAttribute(
			'data-status',
			'ended'
		);
		await page.getByRole('button', { name: 'Actions for Gym' }).click();
		await expect(page.getByRole('menuitem', { name: 'Resume' })).toHaveCount(0);
		await expect(page.getByRole('menuitem', { name: 'Pause' })).toHaveCount(0);
		await page.keyboard.press('Escape');

		await filter(page, 'all').click();
		await expect(seriesRows(page)).toHaveCount(3);

		await expect
			.poll(async () => (await serverExpenses(owner, group.id)).filter((e) => e.series).length)
			.toBe(3);
	});

	test('the list lives on the Information tab, and old recurring links land there', async ({
		as
	}) => {
		const { owner, group, ada, bo } = await setup();
		await createExpense(owner, group, {
			title: 'Rent',
			amount: 1000,
			paidBy: ada,
			paidFor: [ada, bo],
			expenseDate: dateOffset(0),
			recurrence: { rule: 'MONTHLY' }
		});
		const [{ series }] = await serverExpenses(owner, group.id);
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /^Recurring/ })).toHaveCount(0);

		await page.goto(`/groups/${group.id}/recurring?series=${series}`);
		await expect(page).toHaveURL(
			(u) =>
				u.pathname === `/groups/${group.id}/information` && u.searchParams.get('series') === series
		);
		await expect(page.getByRole('heading', { name: 'Recurring expenses' })).toBeVisible();
		await expect(filter(page, 'all')).toHaveAttribute('aria-pressed', 'true');
		await expect(rowOf(page, 'Rent')).toBeInViewport();
	});

	test('sorts the list by next occurrence, name or amount', async ({ as }) => {
		const { owner, group, ada, bo } = await setup();
		// Next occurrence, name and amount each give a different order.
		for (const [title, amount, rule] of [
			['Rent', 90000, 'WEEKLY'],
			['Gym', 3000, 'YEARLY'],
			['Netflix', 1500, 'MONTHLY']
		] as const)
			await createExpense(owner, group, {
				title,
				amount,
				paidBy: ada,
				paidFor: [ada, bo],
				expenseDate: dateOffset(0),
				recurrence: { rule }
			});
		const page = await as(owner);
		await openRecurring(page, group);
		const inOrder = async (titles: string[]) => {
			await expect(seriesRows(page)).toHaveCount(titles.length);
			for (const [i, title] of titles.entries())
				await expect(seriesRows(page).nth(i)).toContainText(title);
		};
		const sortBy = async (name: string) => {
			await page.getByRole('combobox', { name: 'Sort by' }).click();
			await page.getByRole('option', { name }).click();
			await expect(page.getByRole('combobox', { name: 'Sort by' })).toContainText(name);
		};

		await expect(page.getByRole('combobox', { name: 'Sort by' })).toContainText('Next occurrence');
		await inOrder(['Rent', 'Netflix', 'Gym']);
		await sortBy('Name');
		await inOrder(['Gym', 'Netflix', 'Rent']);
		await sortBy('Amount');
		await inOrder(['Rent', 'Gym', 'Netflix']);
	});
});
