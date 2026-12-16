import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	dateOffset,
	runCron,
	serverExpenses,
	type TestUser
} from '../api.js';
import { expect, test } from '../fixtures.js';
import { openGroup, openRecurring, seriesAction, seriesRows } from '../pages.js';
import { expenseLink } from '../offline/actions.js';

// The job works through every due series on the server, so these tests run alone, after the rest.
test.describe.configure({ mode: 'serial' });

const rowOf = (page: Page, title: string) => seriesRows(page).filter({ hasText: title });
const filter = (page: Page, name: string) => page.getByTestId(`filter-${name}`);

const titled = async (user: TestUser, groupId: string, title: string) =>
	(await serverExpenses(user, groupId)).filter((e) => e.title === title);

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
	const ada = group.participants.find((p) => p.name === 'Ada')!.id;
	const bo = group.participants.find((p) => p.name === 'Bo')!.id;
	return { owner, group, ada, bo };
}

test.describe('the recurring-expense cron job', () => {
	test('a due series adds its expenses through the cron job, and the log says so', async ({
		as
	}) => {
		const { owner, group, ada, bo } = await setup();
		await createExpense(owner, group, {
			title: 'Newspaper',
			amount: 500,
			paidBy: ada,
			paidFor: [ada, bo],
			expenseDate: dateOffset(3),
			recurrence: { rule: 'DAILY' }
		});

		await runCron('materializeRecurring');
		await expect.poll(async () => (await titled(owner, group.id, 'Newspaper')).length).toBe(4);

		const made = await titled(owner, group.id, 'Newspaper');
		expect(new Set(made.map((e) => e.series)).size).toBe(1);
		expect(made.map((e) => e.expense_date).sort()).toEqual(
			[3, 2, 1, 0].map((days) => dateOffset(days))
		);

		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /Newspaper/ })).toHaveCount(4);

		await page.getByRole('link', { name: 'Activity' }).click();
		const automatic = page
			.getByTestId('activity-list')
			.locator('li', { hasText: /#\d+ Newspaper was added automatically/ });
		await expect(automatic).toHaveCount(3);
		await expect(automatic.first()).toContainText('Automatic');
		await expect(page.getByTestId('activity-list')).toContainText(
			/started the recurring expense #\d+ Newspaper/
		);

		await openRecurring(page, group);
		await expect(rowOf(page, 'Newspaper')).toContainText('4 expenses so far');
	});

	test('a paused series makes nothing until resumed, and catching up adds the missed expenses', async ({
		as
	}) => {
		const { owner, group, ada } = await setup();
		for (const [title, daysAgo] of [
			['Paper', 3],
			['Sentinel', 2]
		] as const)
			await createExpense(owner, group, {
				title,
				amount: 300,
				paidBy: ada,
				paidFor: [ada],
				expenseDate: dateOffset(daysAgo),
				recurrence: { rule: 'DAILY' }
			});
		const page = await as(owner);
		await openRecurring(page, group);
		await seriesAction(page, 'Paper', 'Pause');
		await expect(page.getByText('Paper is paused')).toBeVisible();

		// The job handles series in due order, so once the later one is done the paused one was passed over.
		await runCron('materializeRecurring');
		await expect.poll(async () => (await titled(owner, group.id, 'Sentinel')).length).toBe(3);
		expect(await titled(owner, group.id, 'Paper')).toHaveLength(1);

		await filter(page, 'paused').click();
		await seriesAction(page, 'Paper', 'Resume');
		await expect(page.getByRole('dialog')).toContainText('Resume Paper?');
		await page.getByRole('radio', { name: /Add them now/ }).check();
		await page.getByRole('dialog').getByRole('button', { name: 'Resume' }).click();
		await expect(page.getByText('Paper is active again')).toBeVisible();

		await runCron('materializeRecurring');
		await expect.poll(async () => (await titled(owner, group.id, 'Paper')).length).toBe(4);
	});

	test('"View expenses" shows the expenses a series made', async ({ as }) => {
		const { owner, group, ada } = await setup();
		await createExpense(owner, group, {
			title: 'Paper',
			paidBy: ada,
			paidFor: [ada],
			expenseDate: dateOffset(1),
			recurrence: { rule: 'DAILY' }
		});
		await createExpense(owner, group, { title: 'Other', paidBy: ada, paidFor: [ada] });
		await runCron('materializeRecurring');
		await expect.poll(async () => (await titled(owner, group.id, 'Paper')).length).toBe(2);

		const page = await as(owner);
		await openRecurring(page, group);
		await seriesAction(page, 'Paper', 'View expenses');
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(page.getByTestId('series-filter')).toBeVisible();
		await expect(expenseLink(page, 'Paper')).toHaveCount(2);
		await expect(expenseLink(page, 'Other')).toHaveCount(0);
	});
});
