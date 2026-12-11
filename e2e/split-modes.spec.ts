import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	serverExpenses,
	type TestGroup,
	type TestUser
} from './api.js';
import { expect, test } from './fixtures.js';
import { fillExpense, type SplitInput } from './offline/actions.js';
import { openGroup } from './pages.js';

const cents = (text: string) => {
	const value = parseInt(text.replace(/[^\d]/g, ''), 10);
	return /[-−–]/.test(text) ? -value : value;
};

async function setup(count: number) {
	const owner = await createUser();
	const names = Array.from({ length: count }, (_, i) => `P${String(i + 1).padStart(2, '0')}`);
	const group = await createGroup(owner, { participants: names });
	const id = new Map(group.participants.map((p) => [p.name, p.id]));
	return { owner, group, names, id };
}

async function openCreate(page: Page, group: TestGroup) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
}

/** What the form says each person owes, in the order the editor lists them (by name). */
async function previewOwed(page: Page, expectedTotal: number, count: number) {
	const owed = page.getByTestId('owed');
	await expect(owed).toHaveCount(count);
	let amounts: number[] = [];
	await expect
		.poll(async () => {
			amounts = (await owed.allInnerTexts()).map(cents);
			return amounts.reduce((sum, amount) => sum + amount, 0);
		})
		.toBe(expectedTotal);
	return amounts;
}

async function storedOwed(owner: TestUser, group: TestGroup) {
	await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(1);
	const [expense] = await serverExpenses(owner, group.id);
	return { expense, owed: new Map(expense.paidFor.map((row) => [row.participant, row.amount])) };
}

test.describe('splitting one euro three ways', () => {
	test('gives 34, 33 and 33, and the extra cent does not always go to the same person', async ({
		as
	}) => {
		const { owner, group, names, id } = await setup(3);
		const page = await as(owner);
		await openCreate(page, group);
		await fillExpense(page, { title: 'One euro', amount: '1.00' });
		const preview = await previewOwed(page, 100, 3);
		expect([...preview].sort()).toEqual([33, 33, 34]);

		await page.getByRole('button', { name: 'Add expense' }).click();
		const { owed } = await storedOwed(owner, group);
		expect(names.map((name) => owed.get(id.get(name)!))).toEqual(preview);

		const everyone = names.map((name) => id.get(name)!);
		for (let i = 0; i < 12; i++) {
			await createExpense(owner, group, {
				title: `Euro ${i}`,
				amount: 100,
				paidBy: everyone[0],
				paidFor: everyone
			});
		}
		const all = await serverExpenses(owner, group.id);
		expect(all).toHaveLength(13);
		const extras = new Set<string>();
		for (const expense of all) {
			expect(expense.paidFor.map((row) => row.amount).sort()).toEqual([33, 33, 34]);
			extras.add(expense.paidFor.find((row) => row.amount === 34)!.participant);
		}
		expect(extras.size).toBeGreaterThan(1);
	});
});

const MODES = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'] as const;
const TOTAL = 10001;

function splitFor(mode: (typeof MODES)[number], names: string[]): SplitInput {
	const n = names.length;
	if (mode === 'EVENLY') return { mode };
	if (mode === 'BY_SHARES') {
		return {
			mode,
			values: Object.fromEntries(names.map((name, i) => [name, String((i % 3) + 1)]))
		};
	}
	if (mode === 'BY_PERCENTAGE') {
		const base = Math.floor(100 / n);
		return {
			mode,
			values: Object.fromEntries(
				names.map((name, i) => [name, String(i === 0 ? 100 - base * (n - 1) : base)])
			)
		};
	}
	const base = Math.floor(TOTAL / n);
	return {
		mode,
		values: Object.fromEntries(
			names.map((name, i) => {
				const amount = i === 0 ? TOTAL - base * (n - 1) : base;
				return [name, (amount / 100).toFixed(2)];
			})
		)
	};
}

test.describe('the preview, the stored amounts and the balances agree to the cent', () => {
	for (const count of [2, 3, 5, 8, 13, 20]) {
		for (const mode of MODES) {
			test(`${count} people, ${mode}`, async ({ as }) => {
				const { owner, group, names, id } = await setup(count);
				const page = await as(owner);
				await openCreate(page, group);
				await fillExpense(page, {
					title: `Split ${mode}`,
					amount: '100.01',
					split: splitFor(mode, names)
				});
				const preview = await previewOwed(page, TOTAL, count);
				await page.getByRole('button', { name: 'Add expense' }).click();
				await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

				const { expense, owed } = await storedOwed(owner, group);
				expect(expense.amount).toBe(TOTAL);
				expect(expense.split_mode).toBe(mode);
				names.forEach((name, i) => expect(owed.get(id.get(name)!), name).toBe(preview[i]));
				expect(preview.reduce((sum, amount) => sum + amount, 0)).toBe(TOTAL);

				await page.getByRole('link', { name: 'Balances' }).click();
				for (const [i, name] of names.entries()) {
					const expected = (expense.paid_by === id.get(name) ? TOTAL : 0) - preview[i];
					const row = page
						.locator('section[aria-labelledby="balances-heading"] li')
						.filter({ hasText: new RegExp(`^${name}\\b`) });
					await expect
						.poll(async () => cents(await row.first().innerText().then(balanceOf)))
						.toBe(expected);
				}
			});
		}
	}
});

/** The signed amount in a balance row, whose text reads "P01 (you) is owed €12.34". */
function balanceOf(rowText: string) {
	const text = rowText.split('\n').find((line) => /\d[.,]\d\d/.test(line)) ?? '';
	return /owes/.test(rowText) ? `-${text}` : text;
}
