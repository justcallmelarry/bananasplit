import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { createGroup, createUser, serverDocuments, serverExpenses, type TestGroup } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './pages.js';

function chunk(type: string, data: Buffer): Buffer {
	const body = Buffer.concat([Buffer.from(type), data]);
	const out = Buffer.alloc(body.length + 8);
	out.writeUInt32BE(data.length, 0);
	body.copy(out, 4);
	out.writeUInt32BE(crc32(body), body.length + 4);
	return out;
}

/** A plain grey PNG of the given size; it compresses to almost nothing however big it is. */
function png(width: number, height: number): Buffer {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x99)]);
	const raw = Buffer.concat(Array.from({ length: height }, () => row));
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(raw)),
		chunk('IEND', Buffer.alloc(0))
	]);
}

const picture = (name: string, width = 40, height = 30) => ({
	name,
	mimeType: 'image/png',
	buffer: png(width, height)
});

const picker = (page: Page) => page.getByTestId('document-picker');
const thumbnails = (page: Page) => page.getByTestId('documents').getByRole('img');

async function openCreate(page: Page, group: TestGroup) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
}

async function loaded(page: Page, count: number) {
	await expect(thumbnails(page)).toHaveCount(count);
	for (let i = 0; i < count; i++) {
		await expect
			.poll(() =>
				thumbnails(page)
					.nth(i)
					.evaluate((img: HTMLImageElement) => img.naturalWidth)
			)
			.toBeGreaterThan(0);
	}
}

test.describe('receipt photos on an expense', () => {
	test('are uploaded on pick, saved with the expense, viewed and removed again', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Taxi');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('12');
		await picker(page).setInputFiles([picture('one.png'), picture('two.png')]);
		await loaded(page, 2);
		await expect(page.getByRole('button', { name: 'Add expense' })).toBeEnabled();

		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(page.getByLabel('2 documents')).toBeVisible();

		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(1);
		const [expense] = await serverExpenses(owner, group.id);
		const stored = await serverDocuments(owner, group.id);
		expect(stored).toHaveLength(2);
		expect(stored.every((doc) => doc.expense === expense.id)).toBe(true);

		await page.getByRole('link', { name: /Taxi/ }).click();
		await loaded(page, 2);

		await page.getByRole('button', { name: 'View document 1' }).click();
		const viewer = page.getByTestId('document-viewer');
		await expect(viewer.getByText('Document 1 of 2')).toBeVisible();
		await expect(viewer.getByRole('button', { name: 'Previous document' })).toBeDisabled();
		await viewer.getByRole('button', { name: 'Next document' }).click();
		await expect(viewer.getByText('Document 2 of 2')).toBeVisible();
		await expect(viewer.getByRole('button', { name: 'Next document' })).toBeDisabled();
		await page.keyboard.press('Escape');
		await expect(viewer).toBeHidden();

		await page.getByRole('button', { name: 'Remove document 1' }).click();
		await expect(thumbnails(page)).toHaveCount(1);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(page.getByLabel('1 document')).toBeVisible();
		await expect.poll(async () => (await serverDocuments(owner, group.id)).length).toBe(1);
	});

	test('big photos are scaled down before they upload', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);

		await picker(page).setInputFiles(picture('wide.png', 3000, 2000));
		await loaded(page, 1);

		const [stored] = await serverDocuments(owner, group.id);
		expect(stored).toMatchObject({ width: 2000, height: 1333 });
	});

	test('a picture removed before saving is deleted on the server', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);

		await picker(page).setInputFiles(picture('oops.png'));
		await loaded(page, 1);
		expect(await serverDocuments(owner, group.id)).toHaveLength(1);

		await page.getByRole('button', { name: 'Remove document 1' }).click();
		await expect(thumbnails(page)).toHaveCount(0);
		await expect.poll(async () => (await serverDocuments(owner, group.id)).length).toBe(0);
	});

	test('refuses what is not an image and keeps going', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);

		await picker(page).setInputFiles([
			{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
			picture('ok.png')
		]);
		await expect(
			page.getByRole('alert').filter({ hasText: 'notes.txt is not an image' })
		).toBeVisible();
		await loaded(page, 1);
		expect(await serverDocuments(owner, group.id)).toHaveLength(1);
	});

	test('an expense with photos keeps them when it is edited without touching them', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);
		await page.getByLabel('Title').fill('Lunch');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('8');
		await picker(page).setInputFiles(picture('keep.png'));
		await loaded(page, 1);
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByLabel('1 document')).toBeVisible();

		await page.getByRole('link', { name: /Lunch/ }).click();
		await expect(page).toHaveURL((u) => u.pathname.endsWith('/edit'));
		await page.getByLabel('Title', { exact: true }).fill('Late lunch');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByRole('link', { name: /Late lunch/ })).toBeVisible();
		await expect(page.getByLabel('1 document')).toBeVisible();
		expect(await serverDocuments(owner, group.id)).toHaveLength(1);
	});
});
