import type { Page } from '@playwright/test';
import { createExpense, createGroup, createUser, type TestGroup } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './pages.js';

async function seedGroup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
	const me = group.participants.find((p) => p.user)!.id;
	const pat = group.participants.find((p) => p.name === 'Pat')!.id;
	const add = (options: Parameters<typeof createExpense>[2]) =>
		createExpense(owner, group, options);
	await add({
		title: 'Weekly shop',
		amount: 4000,
		paidBy: me,
		paidFor: [me, pat],
		expenseDate: '2026-01-05',
		category: 'food-and-drink.groceries'
	});
	await add({
		title: 'Pizza night',
		amount: 3000,
		paidBy: pat,
		paidFor: [me, pat],
		expenseDate: '2026-01-20',
		category: 'food-and-drink.dining-out'
	});
	await add({
		title: 'Market run',
		amount: 2000,
		paidBy: me,
		paidFor: [me],
		expenseDate: '2026-02-10',
		category: 'food-and-drink.groceries'
	});
	await add({
		title: 'Airport taxi',
		amount: 1000,
		paidBy: pat,
		paidFor: [pat],
		expenseDate: '2026-02-14',
		category: 'transportation.taxi'
	});
	return { owner, group, me, pat };
}

/**
 * Opens the stats tab. The data is dated 2026 and the page opens on this year, so the tab is
 * switched to all time unless `allTime` is false; that keeps the sums fixed in any year.
 */
async function openStats(page: Page, group: TestGroup, { allTime = true } = {}) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Stats' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/stats`);
	if (allTime) {
		await page.getByRole('button', { name: 'All time' }).click();
		await expect(page).toHaveURL((u) => u.searchParams.get('range') === 'all');
	}
}

const tile = (page: Page, label: string) =>
	page.locator('div.rounded-xl', { has: page.getByText(label, { exact: true }) }).first();

test.describe('stats', () => {
	test('opens on this year, with the periods in order', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group, { allTime: false });

		const periods = page.getByTestId('stats-range').getByRole('button');
		await expect(periods).toHaveText([
			'This year',
			'This month',
			'Last 30 days',
			'All time',
			'Custom'
		]);
		await expect(periods.first()).toHaveAttribute('aria-pressed', 'true');
		expect(new URL(page.url()).searchParams.has('range')).toBe(false);
	});

	test('shows the totals, categories, people and charts for all time', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group);

		await expect(tile(page, 'Group spending')).toContainText('€100.00');
		await expect(tile(page, 'Your spending')).toContainText('€60.00');
		await expect(tile(page, 'Your share')).toContainText('€55.00');
		await expect(tile(page, 'Expenses')).toContainText('4');
		await expect(tile(page, 'Average expense')).toContainText('€25.00');
		await expect(tile(page, 'Largest expense')).toContainText('€40.00');
		await expect(tile(page, 'Largest expense')).toContainText('Weekly shop');

		const categories = page.getByTestId('category-breakdown');
		await expect(categories.getByRole('button')).toHaveCount(3);
		await expect(categories.getByRole('button').first()).toContainText('Groceries');
		await expect(categories.getByRole('button').first()).toContainText('€60.00');
		await expect(categories.getByRole('button').first()).toContainText('60%');

		const people = page.getByTestId('participant-spending');
		await expect(people.locator('li')).toHaveCount(2);
		await expect(people.locator('li').first()).toContainText('€60.00');

		await expect(page.getByTestId('spending-over-time').locator('svg').first()).toBeVisible();
		await expect(page.getByTestId('monthly-spending').locator('svg').first()).toBeVisible();
		await expect(page.getByTestId('monthly-legend')).toContainText('Food and Drink');
		await expect(page.getByTestId('monthly-legend')).toContainText('Transportation');
	});

	test('a period updates every section without asking the server again', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group);
		await page.waitForLoadState('networkidle');

		const requests: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('/api/')) requests.push(request.url());
		});

		await page.getByRole('button', { name: 'Custom' }).click();
		await page.locator('#stats-from').fill('2026-02-01');
		await page.locator('#stats-to').fill('2026-02-28');

		await expect(tile(page, 'Group spending')).toContainText('€30.00');
		await expect(tile(page, 'Your spending')).toContainText('€20.00');
		await expect(tile(page, 'Your share')).toContainText('€20.00');
		await expect(tile(page, 'Expenses')).toContainText('2');
		const url = new URL(page.url());
		expect(url.searchParams.get('range')).toBe('custom');
		expect(url.searchParams.get('from')).toBe('2026-02-01');
		expect(url.searchParams.get('to')).toBe('2026-02-28');

		const categories = page.getByTestId('category-breakdown');
		await expect(categories.getByRole('button')).toHaveCount(2);
		await expect(categories.getByRole('button').first()).toContainText('67%');
		expect(requests).toEqual([]);

		await page.getByRole('button', { name: 'All time' }).click();
		await expect(tile(page, 'Group spending')).toContainText('€100.00');
		expect(new URL(page.url()).searchParams.get('range')).toBe('all');
		await page.getByRole('button', { name: 'This year' }).click();
		await expect(page.getByRole('button', { name: 'This year' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		expect(new URL(page.url()).searchParams.has('range')).toBe(false);
	});

	test('a period with nothing in it says so and keeps the picker', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group);

		await page.getByRole('button', { name: 'Custom' }).click();
		await page.locator('#stats-from').fill('2020-01-01');
		await page.locator('#stats-to').fill('2020-01-31');
		await expect(page.getByText('No expenses in this period')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Custom' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await page.getByRole('button', { name: 'Last 30 days' }).click();
		await expect(page.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		expect(new URL(page.url()).searchParams.get('range')).toBe('last30');
	});

	test('a category and a month open the expenses behind them', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group);

		await page.getByRole('button', { name: /^Show expenses in Groceries/ }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByTestId('stats-expenses').locator('li')).toHaveCount(2);
		await expect(dialog).toContainText('Weekly shop');
		await expect(dialog).toContainText('Market run');
		await expect(dialog).toContainText('2 expenses, €60.00');
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();

		await page.getByText('Show as a table').first().click();
		await page
			.getByRole('button', { name: /^Show expenses for January 2026/ })
			.first()
			.click();
		await expect(dialog.getByTestId('stats-expenses').locator('li')).toHaveCount(2);
		await expect(dialog).toContainText('Pizza night');
		await expect(dialog).toContainText('2 expenses, €70.00');
	});

	test('the monthly chart can switch between groups and single categories', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group);

		const legend = page.getByTestId('monthly-legend');
		await expect(legend.locator('li')).toHaveCount(2);
		await page.getByRole('button', { name: 'Categories', exact: true }).click();
		await expect(legend.locator('li')).toHaveCount(3);
		await expect(legend).toContainText('Dining Out');
	});

	test('the recurring card counts active series and links to the list', async ({ as }) => {
		const { owner, group, me, pat } = await seedGroup();
		await createExpense(owner, group, {
			title: 'Firewood',
			amount: 1200,
			paidBy: me,
			paidFor: [me, pat],
			expenseDate: '2026-02-05',
			recurrence: { rule: 'MONTHLY' }
		});
		const page = await as(owner);
		await openStats(page, group);

		const card = page.locator('section', { hasText: 'Recurring spending' });
		await expect(card.getByTestId('recurring-count')).toHaveText('1 active recurring expense');
		await expect(card).toContainText('€12.00');
		await expect(card).toContainText('€144.00');
		await card.getByRole('link', { name: 'Manage recurring expenses' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/information`);
	});

	test('a group without recurring expenses has no recurring card', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await openStats(page, group);
		await expect(tile(page, 'Group spending')).toBeVisible();
		await expect(page.getByTestId('recurring-count')).toHaveCount(0);
	});

	test('a new group explains there is nothing to show yet', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openStats(page, group, { allTime: false });
		await expect(page.getByText('Nothing to show yet')).toBeVisible();
	});

	test('fits a 360px phone', async ({ as }) => {
		const { owner, group } = await seedGroup();
		const page = await as(owner);
		await page.setViewportSize({ width: 360, height: 740 });
		await openStats(page, group);
		await expect(tile(page, 'Group spending')).toContainText('€100.00');
		await page.getByRole('button', { name: 'Custom' }).click();
		await expect(page.locator('#stats-from')).toBeVisible();
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);
	});
});
