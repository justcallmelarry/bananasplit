import type { Page } from '@playwright/test';
import {
	categoryId,
	createExpense,
	createGroup,
	createUser,
	dateOffset,
	serverExpenses,
	type TestGroup,
	type TestUser
} from './api.js';
import { expect, test } from './fixtures.js';
import {
	deleteExpense,
	editFromList,
	expenseMenu,
	expenseLink,
	fillExpense,
	openExpense
} from './offline/actions.js';
import { openGroup } from './pages.js';

async function setup(participants = ['Ada', 'Bo', 'Cy']) {
	const owner = await createUser();
	const group = await createGroup(owner, { participants });
	const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
	return { owner, group, id, me: id(participants[0]) };
}

async function openCreate(page: Page, group: TestGroup) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
}

/** Leaves the mirror with the group but none of its expenses, as the group list does. */
async function visitOverviewOnly(page: Page, group: TestGroup) {
	await page.goto('/groups');
	await expect(page.getByRole('link', { name: group.name })).toBeVisible();
}

async function chooseCategory(page: Page, name: string) {
	await page.getByRole('combobox', { name: 'Category' }).click();
	await page.getByRole('option', { name, exact: true }).click();
}

async function onlyExpense(owner: TestUser, group: TestGroup) {
	await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(1);
	return (await serverExpenses(owner, group.id))[0];
}

test.describe('expenses', () => {
	test('the new-expense form focuses the title on a desktop, and its last row clears the save bar on a phone', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await page.setViewportSize({ width: 1100, height: 900 });
		await openCreate(page, group);
		await expect(page.getByLabel('Title')).toBeFocused();

		await page.setViewportSize({ width: 390, height: 600 });
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('90');
		await page.getByRole('radio', { name: 'By amount' }).click();
		await page.getByRole('textbox', { name: 'Amount for Ada' }).fill('10');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByText('The amounts must add up to the total.')).toBeVisible();
		await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
		const bar = await page.getByRole('button', { name: 'Add expense' }).boundingBox();
		const last = await page.getByLabel('Remember this split for next time').boundingBox();
		expect(last!.y + last!.height).toBeLessThanOrEqual(bar!.y);
	});

	test('the form has one back arrow, to the expense list, and the group pages one to the groups', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/groups');

		await page.getByRole('link', { name: 'Add expense' }).first().click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
		const back = page.getByRole('link', { name: 'Back' });
		await expect(back).toHaveCount(1);
		await expect(back).toHaveAttribute('href', `/groups/${group.id}/expenses`);
	});

	test('the group name links back to the group from the add and edit forms', async ({ as }) => {
		const { owner, group, me } = await setup();
		const expense = await createExpense(owner, group, {
			title: 'Lunch',
			amount: 900,
			paidBy: me,
			paidFor: [me]
		});
		const page = await as(owner);
		const nameLink = page.getByRole('heading', { level: 1 }).getByRole('link', {
			name: group.name
		});
		await openGroup(page, group);
		await expect(nameLink).toHaveCount(0);

		await page.getByRole('link', { name: 'Add expense' }).first().click();
		await nameLink.click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await page.goto(`/groups/${group.id}/expenses/${expense.id}/edit`);
		await expect(nameLink).toHaveAttribute('href', `/groups/${group.id}/expenses`);
	});

	test('the reimbursement checkbox sits between who paid and who it was for', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		const y = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!.y;
		const paidBy = await y(page.getByRole('combobox', { name: 'Paid by' }));
		const reimbursement = await y(page.getByLabel('This is a reimbursement'));
		const paidFor = await y(page.getByRole('group', { name: 'Paid for' }));
		expect(paidBy).toBeLessThan(reimbursement);
		expect(reimbursement).toBeLessThan(paidFor);
	});

	test('keep the same room on both sides of a row in the list', async ({ as }) => {
		const { owner, group, me } = await setup();
		await createExpense(owner, group, { title: 'Pizza', paidBy: me, paidFor: [me] });
		const page = await as(owner);
		await openGroup(page, group);

		const row = page.getByRole('listitem').filter({ has: expenseLink(page, 'Pizza') });
		const edges = await row.evaluate((li) => {
			const box = li.getBoundingClientRect();
			const first = li.querySelector('a > :first-child')!.getBoundingClientRect();
			const pencil = li.querySelector('[data-testid="expense-edit"] svg')!.getBoundingClientRect();
			return [first.left - box.left, box.right - pencil.right];
		});
		expect(edges[1]).toBeCloseTo(edges[0], 0);
	});

	test('are created with a category and notes, edited, and deleted', async ({ as }) => {
		const { owner, group, id } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await fillExpense(page, { title: 'Weekly shop', amount: '45.50', paidBy: 'Bo' });
		await chooseCategory(page, 'Groceries');
		await page.getByLabel('Notes').fill('Bought at the market');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(expenseLink(page, 'Weekly shop')).toContainText('€45.50');

		const created = await onlyExpense(owner, group);
		expect(created).toMatchObject({
			title: 'Weekly shop',
			amount: 4550,
			paid_by: id('Bo'),
			notes: 'Bought at the market',
			category: await categoryId(owner, 'food-and-drink.groceries'),
			rev: 1
		});
		expect(created.paidFor.map((row) => row.participant).sort()).toEqual(
			['Ada', 'Bo', 'Cy'].map(id).sort()
		);
		expect(created.paidFor.reduce((sum, row) => sum + row.amount, 0)).toBe(4550);

		await openExpense(page, 'Weekly shop');
		const view = page.getByTestId('expense-view');
		await expect(page.getByRole('heading', { level: 1, name: 'Weekly shop' })).toBeVisible();
		await expect(view.getByTestId('expense-view-amount')).toHaveText('€45.50');
		await expect(view.getByTestId('expense-view-payer')).toHaveText('Bo');
		await expect(view.getByTestId('expense-view-shares').locator('li')).toHaveCount(3);
		await expect(view.getByText('Bought at the market')).toBeVisible();

		await page.getByTestId('expense-view-edit').click();
		await expect(page).toHaveURL((u) => u.pathname.endsWith('/edit'));
		await expect(page.getByLabel('Title')).toHaveValue('Weekly shop');
		await expect(page.getByLabel('Notes')).toHaveValue('Bought at the market');
		await page.getByLabel('Title').fill('Market shop');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('60.00');
		await chooseCategory(page, 'Dining Out');
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page).toHaveURL(
			(u) => u.pathname === `/groups/${group.id}/expenses/${created.id}`
		);
		await expect(view.getByTestId('expense-view-amount')).toHaveText('€60.00');
		await page.getByRole('link', { name: 'Back' }).click();
		await expect(expenseLink(page, 'Market shop')).toContainText('€60.00');
		await expect(expenseLink(page, 'Weekly shop')).toHaveCount(0);

		await expect.poll(async () => (await serverExpenses(owner, group.id))[0].rev).toBe(2);
		const edited = (await serverExpenses(owner, group.id))[0];
		expect(edited).toMatchObject({
			title: 'Market shop',
			amount: 6000,
			category: await categoryId(owner, 'food-and-drink.dining-out')
		});
		expect(edited.paidFor.reduce((sum, row) => sum + row.amount, 0)).toBe(6000);

		await deleteExpense(page, group, 'Market shop');
		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(0);
		await expect(page.getByText('No expenses yet')).toBeVisible();
	});

	test('take arithmetic in the amount, showing the result and saving it', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Pizzas');
		const amount = page.getByRole('textbox', { name: 'Amount', exact: true });
		await amount.fill('12.50+3*4.99');
		await expect(page.getByTestId('money-input-result')).toHaveText('= €27.47');
		await amount.blur();
		await expect(amount).toHaveValue('27.47');
		await expect(page.getByTestId('money-input-result')).toHaveCount(0);

		await amount.fill('100/3');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		const created = await onlyExpense(owner, group);
		expect(created.amount).toBe(3333);
		expect(created.paidFor.reduce((sum, row) => sum + row.amount, 0)).toBe(3333);
	});

	test('on a phone, the calculator keys type operators without leaving the amount', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner, { touch: true });
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Taxis');
		const amount = page.getByRole('textbox', { name: 'Amount', exact: true });
		await amount.fill('20');
		await page.getByRole('button', { name: 'Calculator keys' }).first().tap();
		await expect(amount).toBeFocused();
		await page.getByRole('button', { name: 'Plus' }).tap();
		await expect(amount).toBeFocused();
		await page.keyboard.type('5');
		await page.getByRole('button', { name: 'Divided by' }).tap();
		await page.keyboard.type('2');
		await expect(amount).toHaveValue('20+5÷2');
		await expect(page.getByTestId('money-input-result')).toHaveText('= €22.50');

		await page.getByLabel('Title').tap();
		await expect(amount).toHaveValue('22.50');
		await expect(page.getByRole('button', { name: 'Plus' })).toHaveCount(0);

		await page.getByRole('button', { name: 'Add expense' }).tap();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		expect((await onlyExpense(owner, group)).amount).toBe(2250);
	});

	test('the calculator keys are only offered on touch screens', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);
		await expect(page.getByRole('button', { name: 'Calculator keys' })).toBeHidden();
	});

	test('are refused with the reasons next to the fields, and nothing is created', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openCreate(page, group);

		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname.endsWith('/create'));
		await expect(page.locator('[aria-invalid="true"]').first()).toBeFocused();
		await expect(page.getByRole('textbox', { name: 'Amount', exact: true })).toHaveAttribute(
			'aria-invalid',
			'true'
		);

		await fillExpense(page, { title: 'A', amount: '10.00' });
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByLabel('Title')).toHaveAttribute('aria-invalid', 'true');

		await page.getByLabel('Title').fill('Fixed');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		expect((await onlyExpense(owner, group)).title).toBe('Fixed');
	});

	test('are found by their title, and the search can be cleared', async ({ as }) => {
		const { owner, group, me, id } = await setup();
		for (const title of ['Pizza night', 'Train tickets', 'Pizza ingredients', 'Rent']) {
			await createExpense(owner, group, { title, paidBy: me, paidFor: [me, id('Bo')] });
		}
		const page = await as(owner);
		await openGroup(page, group);
		await expect(expenseLink(page, 'Rent')).toBeVisible();

		const search = page.getByRole('searchbox', { name: 'Search expenses by title' });
		await search.fill('pizza');
		await expect(expenseLink(page, 'Pizza night')).toBeVisible();
		await expect(expenseLink(page, 'Pizza ingredients')).toBeVisible();
		await expect(expenseLink(page, 'Train tickets')).toHaveCount(0);
		await expect(expenseLink(page, 'Rent')).toHaveCount(0);

		await search.fill('nothing like this');
		await expect(page.getByRole('link', { name: /Pizza/ })).toHaveCount(0);

		await page.getByRole('button', { name: 'Clear search' }).click();
		await expect(search).toHaveValue('');
		await expect(expenseLink(page, 'Train tickets')).toBeVisible();
		await expect(expenseLink(page, 'Rent')).toBeVisible();
	});

	test('can be copied into a new expense that has its own id', async ({ as }) => {
		const { owner, group, me, id } = await setup();
		const original = await createExpense(owner, group, {
			title: 'Cinema',
			amount: 2400,
			paidBy: id('Cy'),
			paidFor: [me, id('Cy')],
			notes: 'Row 5'
		});
		const page = await as(owner);
		await visitOverviewOnly(page, group);
		await page.goto(`/groups/${group.id}/expenses/create?duplicate=${original.id}`);

		await expect(page.getByLabel('Title')).toHaveValue('Cinema');
		await expect(page.getByLabel('Notes')).toHaveValue('Row 5');
		await page.getByLabel('Title').fill('Cinema again');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page, 'Cinema again')).toBeVisible();

		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(2);
		const [copy] = (await serverExpenses(owner, group.id)).filter(
			(e) => e.title === 'Cinema again'
		);
		expect(copy.id).not.toBe(original.id);
		expect(copy).toMatchObject({ amount: 2400, paid_by: id('Cy'), notes: 'Row 5' });
	});

	test("are duplicated from the menu on the expense's page, dated today and not repeating", async ({
		as
	}) => {
		const { owner, group, me } = await setup();
		await createExpense(owner, group, {
			title: 'Sauna',
			amount: 1200,
			paidBy: me,
			paidFor: [me],
			expenseDate: dateOffset(40),
			recurrence: { rule: 'MONTHLY' }
		});
		const page = await as(owner);
		await openGroup(page, group);
		await openExpense(page, 'Sauna');
		await expenseMenu(page, 'Duplicate');
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
		await expect(page.getByLabel('Title')).toHaveValue('Sauna');
		await page.getByLabel('Title').fill('Sauna again');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page, 'Sauna again')).toBeVisible();

		await expect
			.poll(async () =>
				(await serverExpenses(owner, group.id)).some((e) => e.title === 'Sauna again')
			)
			.toBe(true);
		const copy = (await serverExpenses(owner, group.id)).find((e) => e.title === 'Sauna again')!;
		expect(copy).toMatchObject({ amount: 1200, expense_date: dateOffset(0), series: '' });
	});

	test('open from a link straight after the group list, before the group was ever opened', async ({
		as
	}) => {
		const { owner, group, me } = await setup();
		const lunch = await createExpense(owner, group, {
			title: 'Lunch',
			amount: 1500,
			paidBy: me,
			paidFor: [me],
			notes: 'Soup'
		});
		const page = await as(owner);
		await visitOverviewOnly(page, group);
		await page.goto(`/groups/${group.id}/expenses/${lunch.id}/edit`);

		await expect(page.getByLabel('Title')).toHaveValue('Lunch');
		await expect(page.getByLabel('Notes')).toHaveValue('Soup');
		await expect(page.getByText('Page not found')).toHaveCount(0);
	});

	test('a reimbursement is marked as one in the list and the form', async ({ as }) => {
		const { owner, group, me } = await setup();
		const page = await as(owner);
		await openCreate(page, group);
		await fillExpense(page, {
			title: 'Paying back',
			amount: '12.00',
			reimbursement: true,
			split: { mode: 'EVENLY', among: ['Bo'] }
		});
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page, 'Paying back')).toBeVisible();

		const saved = await onlyExpense(owner, group);
		expect(saved.is_reimbursement).toBe(true);
		expect(saved.paid_by).toBe(me);

		await editFromList(page, 'Paying back');
		await expect(page.getByLabel('This is a reimbursement')).toBeChecked();
	});
});
