import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { createUser, groupOf, participantsOf, serverExpenses } from './api.js';
import { expect, test } from './fixtures.js';

const fixture = new URL('../tests/fixtures/spliit-export.json', import.meta.url);
const expectedOwed = new URL('../tests/fixtures/spliit-export.expected.json', import.meta.url);

const exportFile = async (change?: (data: Record<string, any>) => void) => {
	const data = JSON.parse(await readFile(fixture, 'utf8'));
	change?.(data);
	return {
		name: 'spliit-export.json',
		mimeType: 'application/json',
		buffer: Buffer.from(JSON.stringify(data))
	};
};

const groupIdOf = (page: Page) => new URL(page.url()).pathname.split('/')[2];

async function openImport(page: Page) {
	await page.goto('/groups/new');
	await page.getByTestId('import-spliit').click();
	await expect(page).toHaveURL((u) => u.pathname === '/groups/import');
}

async function chooseFile(page: Page, file: Awaited<ReturnType<typeof exportFile>>) {
	await page.getByTestId('spliit-file').setInputFiles(file);
}

const importAsAda = async (page: Page) => {
	await chooseFile(page, await exportFile());
	await page.getByTestId('spliit-me').getByText('Ada', { exact: true }).click();
	await page.getByTestId('spliit-import').click();
	await expect(page).toHaveURL((u) => /^\/groups\/[a-z0-9]{15}\/expenses$/.test(u.pathname));
	return groupIdOf(page);
};

test.describe('importing a group from Spliit', () => {
	test('previews the export, imports it into a new group and keeps Spliit’s owed amounts', async ({
		as
	}) => {
		const user = await createUser();
		const page = await as(user);
		await openImport(page);
		await chooseFile(page, await exportFile());

		const preview = page.getByTestId('spliit-preview');
		await expect(page.getByText('Ski trip')).toBeVisible();
		await expect(preview).toContainText('13 expenses');
		await expect(preview).toContainText('4 participants: Ada, Bo, Cy, Dee');
		await expect(page.getByText('1 expense repeats in Spliit')).toBeVisible();
		await expect(page.getByTestId('spliit-import')).toBeDisabled();

		await page.getByTestId('spliit-me').getByText('Ada', { exact: true }).click();
		await expect(page.getByTestId('spliit-import')).toBeEnabled();
		await page.getByTestId('spliit-import').click();

		await expect(page).toHaveURL((u) => /^\/groups\/[a-z0-9]{15}\/expenses$/.test(u.pathname));
		await expect(page.getByText('Imported 13 expenses.')).toBeVisible();
		await expect(page.getByRole('link', { name: /Dinner out/ })).toBeVisible();

		const groupId = groupIdOf(page);
		const expected = JSON.parse(await readFile(expectedOwed, 'utf8')) as {
			participants: Record<string, string>;
			owed: Record<string, Record<string, number>>;
		};
		const names = new Map((await participantsOf(user, groupId)).map((p) => [p.id, p.name]));
		const nameOfSpliitId = new Map(Object.entries(expected.participants).map(([n, id]) => [id, n]));
		const stored = await serverExpenses(user, groupId);
		expect(stored).toHaveLength(13);
		for (const expense of stored) {
			const spliit = expected.owed[(expense as unknown as { external_id: string }).external_id];
			const owed = Object.fromEntries(
				expense.paidFor.map((row) => [names.get(row.participant)!, row.amount])
			);
			expect(owed, expense.title).toEqual(
				Object.fromEntries(
					Object.entries(spliit).map(([id, amount]) => [nameOfSpliitId.get(id)!, amount])
				)
			);
		}

		await page.getByRole('link', { name: 'Activity' }).click();
		await expect(page.getByText('Ada imported 13 expenses from Spliit')).toBeVisible();
	});

	test('importing the same file again into the group adds nothing', async ({ as }) => {
		const user = await createUser();
		const page = await as(user);
		await openImport(page);
		const groupId = await importAsAda(page);

		await openImport(page);
		await chooseFile(page, await exportFile());
		await page.getByTestId('target-existing').click();
		await expect(page.getByTestId('spliit-group')).toContainText('Ski trip');
		await page.getByTestId('spliit-import').click();

		await expect(page).toHaveURL((u) => u.pathname === `/groups/${groupId}/expenses`);
		await expect(page.getByText('Imported 0 expenses. 13 were already there.')).toBeVisible();
		expect(await serverExpenses(user, groupId)).toHaveLength(13);
		expect(await groupOf(user, groupId)).not.toBeNull();
	});

	test('lists the expenses it cannot take, imports nothing until asked to leave them out', async ({
		as
	}) => {
		const user = await createUser();
		const page = await as(user);
		await openImport(page);
		await chooseFile(
			page,
			await exportFile((data) => {
				data.expenses.push({ ...data.expenses[0], id: 'short-title', title: 'x' });
				data.expenses.push({
					...data.expenses[0],
					id: 'no-amount',
					title: 'Free lunch',
					amount: 0
				});
			})
		);
		await page.getByTestId('spliit-me').getByText('Ada', { exact: true }).click();
		await page.getByTestId('spliit-import').click();

		const problems = page.getByTestId('spliit-problems');
		await expect(page.getByText("2 expenses can't be imported")).toBeVisible();
		await expect(problems).toContainText('x');
		await expect(problems).toContainText('Free lunch');
		await expect(page).toHaveURL((u) => u.pathname === '/groups/import');

		await page.getByTestId('spliit-skip').click();
		await expect(page).toHaveURL((u) => /^\/groups\/[a-z0-9]{15}\/expenses$/.test(u.pathname));
		await expect(page.getByText('Imported 13 expenses.')).toBeVisible();
		await expect(page.getByText('2 were left out.')).toBeVisible();
		expect(await serverExpenses(user, groupIdOf(page))).toHaveLength(13);
	});

	test('shows the chosen file, and also takes one dropped on the area', async ({ as }) => {
		const page = await as(await createUser());
		await openImport(page);
		const area = page.getByTestId('file-picker');
		await expect(area.getByRole('button', { name: 'Choose file' })).toBeVisible();

		const file = await exportFile();
		await chooseFile(page, file);
		await expect(page.getByTestId('file-picker-name')).toHaveText(file.name);
		await expect(area.getByRole('button', { name: 'Choose another file' })).toBeVisible();
		await expect(page.getByTestId('spliit-me')).toBeVisible();

		await page.reload();
		await expect(area.getByRole('button', { name: 'Choose file' })).toBeVisible();
		const content = file.buffer.toString();
		const transfer = await page.evaluateHandle(
			([name, text]) => {
				const data = new DataTransfer();
				data.items.add(new File([text], name, { type: 'application/json' }));
				return data;
			},
			[file.name, content]
		);
		await area.dispatchEvent('dragover', { dataTransfer: transfer });
		await expect(area).toHaveAttribute('data-dragging', 'true');
		await area.dispatchEvent('drop', { dataTransfer: transfer });
		await expect(page.getByTestId('file-picker-name')).toHaveText(file.name);
		await expect(page.getByTestId('spliit-me')).toBeVisible();
	});

	test('says when the file is not a Spliit export', async ({ as }) => {
		const page = await as(await createUser());
		await openImport(page);
		await page.getByTestId('spliit-file').setInputFiles({
			name: 'notes.json',
			mimeType: 'application/json',
			buffer: Buffer.from('{"hello": "world"}')
		});
		await expect(page.getByText("This doesn't look like a Spliit export.")).toBeVisible();
		await expect(page.getByTestId('spliit-import')).toHaveCount(0);

		await page.getByTestId('spliit-file').setInputFiles({
			name: 'broken.json',
			mimeType: 'application/json',
			buffer: Buffer.from('{not json')
		});
		await expect(page.getByText("This doesn't look like a Spliit export.")).toBeVisible();
	});
});
