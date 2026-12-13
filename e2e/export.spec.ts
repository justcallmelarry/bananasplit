import { readFile } from 'node:fs/promises';
import type { Download, Page } from '@playwright/test';
import { createExpense, createGroup, createUser } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './pages.js';

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { name: 'Ski: trip', participants: ['Ada', 'Bo', 'Cy'] });
	const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
	await createExpense(owner, group, {
		title: 'Cabin',
		amount: 3000,
		paidBy: id('Ada'),
		paidFor: [id('Ada'), id('Bo'), id('Cy')],
		expenseDate: '2026-02-01',
		category: 'food-and-drink.groceries'
	});
	await createExpense(owner, group, {
		title: '=HYPERLINK("http://evil.example")',
		amount: 1001,
		paidBy: id('Bo'),
		paidFor: [id('Bo'), id('Cy')],
		expenseDate: '2026-02-02',
		notes: 'a "quoted", note'
	});
	await createExpense(owner, group, {
		title: 'Rent',
		amount: 80000,
		paidBy: id('Cy'),
		paidFor: [id('Ada'), id('Cy')],
		expenseDate: '2026-02-03',
		recurrence: { rule: 'MONTHLY' }
	});
	await createExpense(owner, group, {
		title: 'Fondue',
		amount: 5000,
		paidBy: id('Ada'),
		paidFor: [id('Ada'), id('Bo')],
		expenseDate: '2026-02-04',
		original: { amount: 4600, currency: 'CHF', rate: 1.087 }
	});
	return { owner, group, id };
}

async function exportAs(page: Page, kind: 'Spreadsheet (CSV)' | 'Data (JSON)'): Promise<Download> {
	if (!page.url().endsWith('/settings')) {
		await page.getByRole('link', { name: 'Settings' }).click();
		await expect(page).toHaveURL(/\/settings$/);
	}
	await page.getByTestId('export-menu').click();
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('menuitem', { name: kind }).click()
	]);
	return download;
}

const textOf = async (download: Download) => readFile((await download.path())!, 'utf8');

/** Splits CSV text into rows of cells, honouring quotes. */
function parseCsv(text: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (char === '"') quoted = false;
			else cell += char;
		} else if (char === '"') quoted = true;
		else if (char === ',') {
			row.push(cell);
			cell = '';
		} else if (char === '\r' && text[i + 1] === '\n') {
			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
			i++;
		} else cell += char;
	}
	return rows;
}

function records(text: string) {
	const [header, ...rows] = parseCsv(text.replace(/^﻿/, ''));
	return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
}

test.describe('export', () => {
	test('lives in the group settings, not above the expense list', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /Fondue/ })).toBeVisible();
		await expect(page.getByTestId('export-menu')).toHaveCount(0);

		await page.getByRole('link', { name: 'Settings' }).click();
		await expect(page.getByRole('heading', { name: 'Export' })).toBeVisible();
		await expect(page.getByTestId('export-menu')).toBeVisible();
	});

	test('the CSV matches the expense list, with a share column per participant', async ({ as }) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /Fondue/ })).toContainText('€50.00');

		const download = await exportAs(page, 'Spreadsheet (CSV)');
		expect(download.suggestedFilename()).toMatch(/^Ski-trip-\d{4}-\d{2}-\d{2}\.csv$/);
		const text = await textOf(download);
		expect(text.startsWith('﻿')).toBe(true);

		const rows = records(text);
		expect(rows.map((r) => r.title)).toEqual([
			'Fondue',
			'Rent',
			`'=HYPERLINK("http://evil.example")`,
			'Cabin'
		]);
		const byTitle = Object.fromEntries(rows.map((r) => [r.title, r]));

		expect(byTitle.Cabin).toMatchObject({
			date: '2026-02-01',
			amount: '30.00',
			currency: 'EUR',
			paid_by: 'Ada',
			category_group: 'Food and Drink',
			category: 'Groceries',
			'owed: Ada': '10.00',
			'owed: Bo': '10.00',
			'owed: Cy': '10.00'
		});
		expect(byTitle.Rent).toMatchObject({
			amount: '800.00',
			recurrence: 'MONTHLY',
			series_status: 'active',
			'owed: Ada': '400.00',
			'owed: Bo': '',
			'owed: Cy': '400.00'
		});
		expect(byTitle.Fondue).toMatchObject({
			amount: '50.00',
			original_amount: '46.00',
			original_currency: 'CHF',
			conversion_rate: '1.087'
		});
		expect(byTitle[`'=HYPERLINK("http://evil.example")`].notes).toBe('a "quoted", note');

		for (const row of rows) {
			const owed = ['Ada', 'Bo', 'Cy']
				.map((name) => row[`owed: ${name}`])
				.filter((cell) => cell !== '')
				.reduce((sum, cell) => sum + Math.round(Number(cell) * 100), 0);
			expect(owed, row.title).toBe(Math.round(Number(row.amount) * 100));
		}
	});

	test('the JSON holds the group, minor-unit amounts, shares, series and activity', async ({
		as
	}) => {
		const { owner, group, id } = await setup();
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /Fondue/ })).toBeVisible();

		const download = await exportAs(page, 'Data (JSON)');
		expect(download.suggestedFilename()).toMatch(/^Ski-trip-\d{4}-\d{2}-\d{2}\.json$/);
		const json = JSON.parse(await textOf(download));

		expect(json).toMatchObject({
			format: 'bananasplit-export',
			version: 1,
			group: { id: group.id, name: 'Ski: trip', currencyCode: 'EUR', currencyDecimalDigits: 2 }
		});
		expect(json.participants.map((p: { name: string }) => p.name).sort()).toEqual([
			'Ada',
			'Bo',
			'Cy'
		]);
		expect(json.expenses).toHaveLength(4);
		const cabin = json.expenses.find((e: { title: string }) => e.title === 'Cabin');
		expect(cabin).toMatchObject({
			amount: 3000,
			paidById: id('Ada'),
			splitMode: 'EVENLY',
			category: { key: 'food-and-drink.groceries' }
		});
		expect(cabin.paidFor.map((row: { amount: number }) => row.amount)).toEqual([1000, 1000, 1000]);
		const fondue = json.expenses.find((e: { title: string }) => e.title === 'Fondue');
		expect(fondue).toMatchObject({
			originalAmount: 4600,
			originalCurrency: 'CHF',
			conversionRate: 1.087
		});
		expect(json.recurringSeries).toHaveLength(1);
		expect(json.recurringSeries[0]).toMatchObject({ rule: 'MONTHLY', status: 'active' });
		expect(json.activities.length).toBeGreaterThanOrEqual(4);
		expect(json.activities[0]).toHaveProperty('type');
	});

	test('an empty group exports only the header', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const page = await as(owner);
		await openGroup(page, group);

		const rows = parseCsv((await textOf(await exportAs(page, 'Spreadsheet (CSV)'))).slice(1));
		expect(rows).toHaveLength(1);
		expect(rows[0]).toContain('owed: Ada');
	});

	test('the JSON holds the whole activity log, not only what the device keeps', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const [ada, bo] = group.participants.map((p) => p.id);
		for (let batch = 0; batch < 11; batch++) {
			await Promise.all(
				Array.from({ length: 10 }, (_, i) =>
					createExpense(owner, group, {
						title: `Round ${batch * 10 + i}`,
						amount: 100,
						paidBy: ada,
						paidFor: [ada, bo]
					})
				)
			);
		}
		const page = await as(owner);
		await openGroup(page, group);
		await expect(page.getByRole('link', { name: /Round/ }).first()).toBeVisible();

		const download = await exportAs(page, 'Data (JSON)');
		const json = JSON.parse(await textOf(download));
		expect(json.expenses).toHaveLength(110);
		expect(json.activities.length).toBeGreaterThanOrEqual(110);
		expect(new Set(json.activities.map((a: { id: string }) => a.id)).size).toBe(
			json.activities.length
		);
	});
});
