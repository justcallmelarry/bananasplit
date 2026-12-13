import type { Page } from '@playwright/test';
import { createGroup, createUser, serverDocuments, serverExpenses } from '../api.js';
import { pdf, picture } from '../images.js';
import { openGroup, expenseLink, pendingMarks } from './actions.js';
import { openAdvanced } from '../pages.js';
import { expect, test } from './fixtures.js';

const picker = (page: Page) => page.getByTestId('document-picker');
const thumbnails = (page: Page) => page.getByTestId('documents').getByRole('img');
const RATES = '**/api/bananasplit/rates?*';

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

async function openCreate(page: Page, group: { id: string; name: string }) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
}

async function chooseCurrency(page: Page, code: string) {
	await page.getByRole('combobox', { name: 'Currency' }).click();
	await page.getByRole('option', { name: new RegExp(`^${code} `) }).click();
}

test.describe('receipt photos picked offline', () => {
	test('wait on the device, survive a restart, and upload once with the expense', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await phone.installed();
		await phone.goOffline();

		await openCreate(page(), group);
		await page().getByLabel('Title').fill('Taxi');
		await page().getByRole('textbox', { name: 'Amount', exact: true }).fill('12');
		await picker(page()).setInputFiles([picture('one.png'), picture('two.png')]);
		await loaded(page(), 2);
		await expect(page().getByTestId('document-pending')).toHaveCount(2);
		await expect(page().getByTestId('documents-pending-note')).toBeVisible();
		await page().getByRole('button', { name: 'Add expense' }).click();
		await expect(page()).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(page().getByLabel('2 documents')).toBeVisible();
		await expect(pendingMarks(page())).toHaveCount(1);

		await phone.restart(`/groups/${group.id}/expenses`);
		await expect(pendingMarks(page())).toHaveCount(1);
		await expenseLink(page(), 'Taxi').click();
		await expect(page()).toHaveURL((u) => u.pathname.endsWith('/edit'));
		await loaded(page(), 2);
		await page().getByRole('button', { name: 'View document 1' }).click();
		await expect(page().getByTestId('document-viewer').getByRole('img')).toBeVisible();
		await page().keyboard.press('Escape');
		await page().getByRole('button', { name: 'Remove document 2' }).click();
		await page().getByRole('button', { name: 'Save' }).click();
		await expect(page().getByLabel('1 document')).toBeVisible();
		expect(await serverDocuments(owner, group.id)).toEqual([]);

		await phone.goOnline();
		await expect(pendingMarks(page())).toHaveCount(0);

		const [expense] = await serverExpenses(owner, group.id);
		expect(await serverExpenses(owner, group.id)).toHaveLength(1);
		const stored = await serverDocuments(owner, group.id);
		expect(stored).toHaveLength(1);
		expect(stored[0].expense).toBe(expense.id);

		const left = await phone.dumpIndexedDb();
		for (const tables of Object.values(left)) expect(tables.pending_documents).toEqual([]);
	});

	test('a PDF picked offline waits as a file tile and uploads with the expense', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await phone.installed();
		await phone.goOffline();

		await openCreate(page(), group);
		await page().getByLabel('Title').fill('Train');
		await page().getByRole('textbox', { name: 'Amount', exact: true }).fill('42');
		await picker(page()).setInputFiles(pdf('ticket.pdf'));
		await expect(page().getByTestId('documents').getByTestId('document-pdf')).toContainText(
			'ticket.pdf'
		);
		await expect(page().getByTestId('document-pending')).toHaveCount(1);
		await page().getByRole('button', { name: 'Add expense' }).click();
		await expect(page().getByLabel('1 document')).toBeVisible();

		await phone.restart(`/groups/${group.id}/expenses`);
		await expenseLink(page(), 'Train').click();
		await expect(page().getByTestId('documents').getByTestId('document-pdf')).toContainText(
			'ticket.pdf'
		);

		// The edit form shows no pending marks, so the server is what is waited on.
		await phone.goOnline();
		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(1);
		const [expense] = await serverExpenses(owner, group.id);
		const stored = await serverDocuments(owner, group.id);
		expect(stored).toHaveLength(1);
		expect(stored[0]).toMatchObject({ expense: expense.id });
		expect(stored[0].file).toMatch(/^ticket_\w{10}\.pdf$/);
	});

	test('discarding the change drops the pictures that waited for it', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.goOffline();

		await openCreate(phone.page, group);
		await phone.page.getByLabel('Title').fill('Taxi');
		await phone.page.getByRole('textbox', { name: 'Amount', exact: true }).fill('12');
		await picker(phone.page).setInputFiles(picture('one.png'));
		await loaded(phone.page, 1);
		await phone.page.getByRole('button', { name: 'Add expense' }).click();
		await expect(pendingMarks(phone.page)).toHaveCount(1);

		const waiting = async () =>
			Object.values(await phone.dumpIndexedDb()).flatMap((t) => t.pending_documents ?? []);
		expect(await waiting()).toHaveLength(1);

		await phone.page.getByTestId('connectivity-status').click();
		await phone.page.getByRole('button', { name: 'Discard' }).click();
		await phone.page.getByRole('button', { name: 'Discard' }).last().click();
		await expect(pendingMarks(phone.page)).toHaveCount(0);
		await expect.poll(waiting).toEqual([]);
	});
});

test.describe('exchange rates offline', () => {
	test('a rate looked up earlier is used offline, a typed one is kept, both reach the server', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await phone.installed();

		await page().route(RATES, (route) => {
			const url = new URL(route.request().url());
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify([
					{
						date: url.searchParams.get('date'),
						base: url.searchParams.get('base'),
						quote: url.searchParams.get('quote'),
						rate: 0.0912
					}
				])
			});
		});
		await openCreate(page(), group);
		await openAdvanced(page());
		await chooseCurrency(page(), 'SEK');
		await expect(page().getByLabel('Exchange rate')).toHaveValue('0.0912');
		await page().unroute(RATES);

		await phone.goOffline();
		await openCreate(page(), group);
		await page().getByLabel('Title').fill('Ferry');
		await openAdvanced(page());
		await chooseCurrency(page(), 'SEK');
		await expect(page().getByLabel('Exchange rate')).toHaveValue('0.0912');
		await page().getByRole('textbox', { name: 'Amount in SEK' }).fill('250');
		await expect(page().getByRole('textbox', { name: 'Amount', exact: true })).toHaveValue('22.80');
		await page().getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page(), 'Ferry')).toBeVisible();

		await openCreate(page(), group);
		await page().getByLabel('Title').fill('Taxi');
		await openAdvanced(page());
		await chooseCurrency(page(), 'NOK');
		await expect(page().getByTestId('rate-status')).toContainText('no rate is saved');
		await expect(page().getByLabel('Exchange rate')).toHaveValue('');
		await page().getByLabel('Exchange rate').fill('0.085');
		await page().getByRole('textbox', { name: 'Amount in NOK' }).fill('100');
		await expect(page().getByRole('textbox', { name: 'Amount', exact: true })).toHaveValue('8.50');
		await page().getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(page(), 'Taxi')).toBeVisible();

		await page().getByTestId('connectivity-status').click();
		await expect(page().getByTestId('rate-source')).toHaveText(/typed/);

		await page().route(RATES, (route) =>
			route.fulfill({
				status: 502,
				contentType: 'application/json',
				body: JSON.stringify({
					message: 'down',
					data: { rates: { code: 'ratesUnavailable' } }
				})
			})
		);
		await phone.goOnline();
		await expect(pendingMarks(page())).toHaveCount(0);

		const saved = await serverExpenses(owner, group.id);
		expect(saved.find((e) => e.title === 'Ferry')).toMatchObject({
			amount: 2280,
			original_amount: 25000,
			original_currency: 'SEK',
			conversion_rate: 0.0912
		});
		expect(saved.find((e) => e.title === 'Taxi')).toMatchObject({
			amount: 850,
			original_amount: 10000,
			original_currency: 'NOK',
			conversion_rate: 0.085
		});
	});
});

test.describe('a fresher rate for a typed one', () => {
	async function typedOffline(device: Parameters<Parameters<typeof test>[2]>[0]['device']) {
		const owner = await createUser();
		const group = await createGroup(owner);
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.goOffline();

		await openCreate(phone.page, group);
		await phone.page.getByLabel('Title').fill('Taxi');
		await openAdvanced(phone.page);
		await chooseCurrency(phone.page, 'NOK');
		await phone.page.getByLabel('Exchange rate').fill('0.085');
		await phone.page.getByRole('textbox', { name: 'Amount in NOK' }).fill('100');
		await phone.page.getByRole('button', { name: 'Add expense' }).click();
		await expect(expenseLink(phone.page, 'Taxi')).toBeVisible();

		await phone.page.route(RATES, (route) => {
			const url = new URL(route.request().url());
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify([
					{
						date: url.searchParams.get('date'),
						base: url.searchParams.get('base'),
						quote: url.searchParams.get('quote'),
						rate: 0.1
					}
				])
			});
		});
		await phone.goOnline();
		await phone.page.getByTestId('connectivity-status').click();
		await expect(phone.page.getByTestId('rate-offer')).toContainText('1 NOK = 0.1');
		await expect(phone.page.getByTestId('rate-offer')).toContainText('from €8.50 to €10.00');
		expect(await serverExpenses(owner, group.id)).toEqual([]);
		return { owner, group, phone };
	}

	test('is used when taken: the server gets the new rate and amount', async ({ device }) => {
		const { owner, group, phone } = await typedOffline(device);
		await phone.page.getByRole('button', { name: 'Use the new rate' }).click();
		await expect(pendingMarks(phone.page)).toHaveCount(0);
		expect((await serverExpenses(owner, group.id))[0]).toMatchObject({
			amount: 1000,
			original_amount: 10000,
			original_currency: 'NOK',
			conversion_rate: 0.1
		});
	});

	test('is dropped when kept: the typed rate reaches the server', async ({ device }) => {
		const { owner, group, phone } = await typedOffline(device);
		await phone.page.getByRole('button', { name: 'Keep my rate' }).click();
		await expect(pendingMarks(phone.page)).toHaveCount(0);
		expect((await serverExpenses(owner, group.id))[0]).toMatchObject({
			amount: 850,
			conversion_rate: 0.085
		});
	});
});

test.describe('receipt photos of synced expenses offline', () => {
	test('a photo seen online is still there after going offline and restarting', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await phone.installed();

		await openCreate(page(), group);
		await page().getByLabel('Title').fill('Hotel');
		await page().getByRole('textbox', { name: 'Amount', exact: true }).fill('90');
		await picker(page()).setInputFiles(picture('receipt.png'));
		await loaded(page(), 1);
		await page().getByRole('button', { name: 'Add expense' }).click();
		await expect(page().getByRole('button', { name: 'View 1 document' })).toBeVisible();

		const kept = async () => {
			const dump = await phone.dumpIndexedDb();
			return Object.values(dump)
				.flatMap((tables) => tables.document_files ?? [])
				.map((row) => (row as { variant: string }).variant)
				.sort();
		};
		await expect.poll(kept).toEqual(['256x256']);

		await page().getByRole('button', { name: 'View 1 document' }).click();
		const viewer = page().getByTestId('document-viewer');
		await expect(viewer.getByRole('img')).toBeVisible();
		await expect.poll(kept).toEqual(['256x256', 'original']);
		await page().keyboard.press('Escape');

		await phone.goOffline();
		await phone.restart(`/groups/${group.id}/expenses`);
		await page().getByRole('button', { name: 'View 1 document' }).click();
		const reopened = page().getByTestId('document-viewer').getByRole('img');
		await expect(reopened).toBeVisible();
		await expect
			.poll(() => reopened.evaluate((img: HTMLImageElement) => img.naturalWidth))
			.toBeGreaterThan(0);
	});
});
