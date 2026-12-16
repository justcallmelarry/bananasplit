import type { Page } from '@playwright/test';
import { createGroup, createUser, serverDocuments, serverExpenses, type TestGroup } from './api.js';
import { expect, test } from './fixtures.js';
import { editFromList, openExpense } from './offline/actions.js';
import { pdf, picture } from './images.js';
import { openGroup } from './pages.js';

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

		await openExpense(page, 'Taxi');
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

		await page.getByTestId('expense-view-edit').click();
		await loaded(page, 2);
		await page.getByRole('button', { name: 'Remove document 1' }).click();
		await expect(thumbnails(page)).toHaveCount(1);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL(
			(u) => u.pathname === `/groups/${group.id}/expenses/${expense.id}`
		);
		await expect(thumbnails(page)).toHaveCount(1);
		await page.getByRole('link', { name: 'Back' }).click();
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

	test('refuses what is neither a picture nor a PDF and keeps going', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);

		await picker(page).setInputFiles([
			{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') },
			picture('ok.png')
		]);
		await expect(
			page.getByRole('alert').filter({ hasText: 'notes.txt cannot be attached' })
		).toBeVisible();
		await loaded(page, 1);
		expect(await serverDocuments(owner, group.id)).toHaveLength(1);
	});

	test('a PDF is attached as a file, shown by its name and opened in a new tab', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Hotel');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('180');
		await picker(page).setInputFiles([pdf('hotel-invoice.pdf'), picture('lobby.png')]);
		const tile = page.getByTestId('documents').getByTestId('document-pdf');
		await expect(tile).toContainText('hotel_invoice.pdf');
		await expect(page.getByTestId('documents').locator('img')).toHaveCount(1);
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByLabel('2 documents')).toBeVisible();

		await expect.poll(async () => (await serverDocuments(owner, group.id)).length).toBe(2);
		const stored = await serverDocuments(owner, group.id);
		const invoice = stored.find((doc) => doc.file.endsWith('.pdf'))!;
		expect(invoice.file).toMatch(/^hotel_invoice_\w{10}\.pdf$/);
		expect(invoice.width).toBe(0);

		const thumbs: string[] = [];
		page.on('request', (request) => {
			if (request.url().includes('.pdf') && request.url().includes('thumb=')) {
				thumbs.push(request.url());
			}
		});
		await openExpense(page, 'Hotel');
		await page.getByRole('button', { name: 'View document 1' }).click();
		const viewer = page.getByTestId('document-viewer');
		// The page shows the documents in the order the server returns them.
		await expect(viewer.getByText('Document 1 of 2')).toBeVisible();
		if ((await viewer.getByTestId('document-pdf').count()) === 0) {
			await viewer.getByRole('button', { name: 'Next document' }).click();
		}
		await expect(viewer.getByTestId('document-pdf')).toContainText('hotel_invoice.pdf');
		// Headless Chromium downloads a PDF instead of showing it, so the request is what is checked.
		const path = `/api/files/expense_documents/${invoice.id}/${invoice.file}`;
		const [request] = await Promise.all([
			page.context().waitForEvent('request', (r) => r.url().includes(path)),
			viewer.getByRole('button', { name: 'Open PDF' }).click()
		]);
		expect(request.frame().page()).not.toBe(page);
		expect(new URL(request.url()).searchParams.get('token')).toBeTruthy();
		expect(thumbs).toEqual([]);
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

		await editFromList(page, 'Lunch');
		await page.getByLabel('Title', { exact: true }).fill('Late lunch');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByRole('link', { name: /Late lunch/ })).toBeVisible();
		await expect(page.getByLabel('1 document')).toBeVisible();
		expect(await serverDocuments(owner, group.id)).toHaveLength(1);
	});

	test("the expense's page opens the photos, and swiping steps through them", async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);
		await page.getByLabel('Title').fill('Ferry');
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('30');
		await picker(page).setInputFiles([picture('one.png'), picture('two.png')]);
		await loaded(page, 2);
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		await expect(page.getByLabel('2 documents')).toBeVisible();
		await openExpense(page, 'Ferry');
		await page.getByRole('button', { name: 'View document 1' }).click();
		const viewer = page.getByTestId('document-viewer');
		await expect(viewer.getByText('Document 1 of 2')).toBeVisible();

		const surface = viewer.getByTestId('document-swipe');
		const box = (await surface.boundingBox())!;
		const y = box.y + box.height / 2;
		const drag = async (from: number, to: number) => {
			await page.mouse.move(from, y);
			await page.mouse.down();
			await page.mouse.move(to, y, { steps: 5 });
			await page.mouse.up();
		};
		await drag(box.x + box.width * 0.8, box.x + box.width * 0.2);
		await expect(viewer.getByText('Document 2 of 2')).toBeVisible();
		await expect(viewer.getByRole('img')).toBeVisible();
		await drag(box.x + box.width * 0.2, box.x + box.width * 0.8);
		await expect(viewer.getByText('Document 1 of 2')).toBeVisible();
		await drag(box.x + box.width * 0.5, box.x + box.width * 0.5 + 10);
		await expect(viewer.getByText('Document 1 of 2')).toBeVisible();
	});

	test('an upload shows how far it has got and can be cancelled', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openCreate(page, group);
		await page.route('**/api/collections/expense_documents/records', () => {});

		await picker(page).setInputFiles(picture('slow.png'));
		const tile = page.getByTestId('document-uploading');
		await expect(tile.getByTestId('document-progress')).toContainText('%');
		await tile.getByRole('button', { name: 'Cancel uploading slow.png' }).click();
		await expect(tile).toHaveCount(0);
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'Add expense' })).toBeEnabled();
		expect(await serverDocuments(owner, group.id)).toHaveLength(0);
	});
});
