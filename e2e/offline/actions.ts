import { expect, type Page } from '@playwright/test';
import type { TestGroup } from '../api.js';

export type SplitInput =
	| { mode: 'EVENLY'; among?: string[] }
	| { mode: 'BY_SHARES'; values: Record<string, string> }
	| { mode: 'BY_PERCENTAGE'; values: Record<string, string> }
	| { mode: 'BY_AMOUNT'; values: Record<string, string> };

const MODE_LABEL = {
	EVENLY: 'Evenly',
	BY_SHARES: 'By shares',
	BY_PERCENTAGE: 'By percentage',
	BY_AMOUNT: 'By amount'
} as const;

const FIELD_LABEL = {
	BY_SHARES: 'Shares for',
	BY_PERCENTAGE: 'Percentage for',
	BY_AMOUNT: 'Amount for'
} as const;

export type NewExpense = {
	title: string;
	amount: string;
	paidBy?: string;
	reimbursement?: boolean;
	split?: SplitInput;
};

/** Opens a group from the list, so the page works from the mirror whatever the network does. */
export async function openGroup(page: Page, group: Pick<TestGroup, 'id' | 'name'>) {
	await page.goto('/groups');
	await page.getByRole('link', { name: group.name }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
}

export async function fillExpense(page: Page, expense: NewExpense) {
	await page.getByLabel('Title').fill(expense.title);
	await page.getByRole('textbox', { name: 'Amount', exact: true }).fill(expense.amount);
	if (expense.reimbursement) await page.getByLabel('This is a reimbursement').check();
	if (expense.paidBy) {
		await page.getByRole('combobox', { name: 'Paid by' }).click();
		await page.getByRole('option', { name: expense.paidBy }).click();
	}
	const split = expense.split;
	if (!split) return;
	await page.getByRole('radio', { name: MODE_LABEL[split.mode] }).click();
	if (split.mode === 'EVENLY') {
		if (split.among) {
			await page.getByRole('button', { name: 'Select none' }).click();
			for (const name of split.among) await page.getByRole('checkbox', { name }).check();
		}
		return;
	}
	for (const [name, value] of Object.entries(split.values)) {
		await page.getByRole('textbox', { name: `${FIELD_LABEL[split.mode]} ${name}` }).fill(value);
	}
}

/** Adds an expense through the form of the open group, and waits for the list to show it. */
export async function addExpense(page: Page, group: Pick<TestGroup, 'id'>, expense: NewExpense) {
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
	await fillExpense(page, expense);
	await page.getByRole('button', { name: 'Add expense' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
	await expect(expenseLink(page, expense.title)).toBeVisible();
}

export const expenseLink = (page: Page, title: string) =>
	page.getByRole('link', { name: new RegExp(title) });

export const pendingMarks = (page: Page) => page.getByTestId('pending-mark');

/** The pencil beside an expense row, which opens the form straight from the list. */
export const expenseEditButton = (page: Page, title: string) =>
	page
		.getByRole('listitem')
		.filter({ has: expenseLink(page, title) })
		.getByTestId('expense-edit');

/** Opens an expense's page from the list. */
export async function openExpense(page: Page, title: string) {
	await expenseLink(page, title).click();
	await expect(page).toHaveURL((u) => /\/expenses\/[^/]+$/.test(u.pathname));
	await expect(page.getByTestId('expense-view')).toBeVisible();
}

/** Picks an action from the menu beside Edit on an expense's page. */
export async function expenseMenu(page: Page, action: 'Duplicate' | 'Delete') {
	await page.getByTestId('expense-view-more').click();
	await page.getByRole('menuitem', { name: action }).click();
}

/** Opens an expense's form with the pencil on the list. */
export async function editFromList(page: Page, title: string) {
	await expenseEditButton(page, title).click();
	await expect(page).toHaveURL((u) => u.pathname.endsWith('/edit'));
}

/** Opens an expense from the list, changes its amount and saves. */
export async function changeAmount(
	page: Page,
	group: Pick<TestGroup, 'id'>,
	title: string,
	amount: string
) {
	await editFromList(page, title);
	await page.getByRole('textbox', { name: 'Amount', exact: true }).fill(amount);
	await page.getByRole('button', { name: 'Save changes' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
}

export async function deleteExpense(page: Page, group: Pick<TestGroup, 'id'>, title: string) {
	await openExpense(page, title);
	await expenseMenu(page, 'Delete');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
	await expect(expenseLink(page, title)).toHaveCount(0);
}
