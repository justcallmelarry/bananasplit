import type { Locator, Page } from '@playwright/test';
import { createExpense, createGroup, createUser, serverExpenses, type TestGroup } from './api.js';
import { expect, test } from './fixtures.js';
import { editFromList } from './offline/actions.js';
import { openAdvanced, openGroup } from './pages.js';

type Answer = { status: number; body: unknown };

/** The rates proxy is covered by the integration tests; here the browser is given the answer. */
async function answerRates(page: Page, answer: Answer | ((url: URL) => Answer)) {
	const asked: URL[] = [];
	await page.route('**/api/bananasplit/rates?*', (route) => {
		const url = new URL(route.request().url());
		asked.push(url);
		const { status, body } = typeof answer === 'function' ? answer(url) : answer;
		return route.fulfill({
			status,
			contentType: 'application/json',
			body: JSON.stringify(body)
		});
	});
	return asked;
}

const found = (rate: number, date?: string): Answer | ((url: URL) => Answer) => {
	return (url) => ({
		status: 200,
		body: [
			{
				date: date ?? url.searchParams.get('date'),
				base: url.searchParams.get('base'),
				quote: url.searchParams.get('quote'),
				rate
			}
		]
	});
};

async function openCreate(page: Page, group: TestGroup) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Add expense' }).first().click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses/create`);
}

async function chooseCurrency(page: Page, code: string) {
	await page.getByRole('combobox', { name: 'Currency' }).click();
	await page.getByRole('option', { name: new RegExp(`^${code} `) }).click();
}

const amount = (page: Page) => page.getByRole('textbox', { name: 'Amount', exact: true });
const rateValue = (page: Page | Locator) => page.getByTestId('rate-value');
const rateField = (page: Page | Locator) => page.getByLabel('Exchange rate');

test.describe('an expense in another currency', () => {
	test('is typed abroad, converted at the looked-up rate and saved with all three values', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		const asked = await answerRates(page, found(0.0912));
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Ferry');
		await openAdvanced(page);
		await chooseCurrency(page, 'SEK');
		await expect(rateValue(page)).toHaveText('SEK\u00a01.00 = €0.0912');
		await expect(rateField(page)).toHaveCount(0);
		expect(asked.at(-1)!.searchParams.get('base')).toBe('SEK');
		expect(asked.at(-1)!.searchParams.get('quote')).toBe('EUR');

		await amount(page).fill('250');
		await expect(page.getByText('€22.80 in the group currency')).toBeVisible();

		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(page.getByRole('link', { name: /Ferry/ })).toContainText('€22.80');
		await expect(page.getByRole('link', { name: /Ferry/ })).toContainText('SEK\u00a0250.00');

		await expect.poll(async () => (await serverExpenses(owner, group.id)).length).toBe(1);
		const [saved] = await serverExpenses(owner, group.id);
		expect(saved).toMatchObject({
			amount: 2280,
			original_amount: 25000,
			original_currency: 'SEK',
			conversion_rate: 0.0912
		});
	});

	test('the rate is changed on request: typing one stops the lookup, and the amount follows', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		const asked = await answerRates(page, found(0.0912));
		await openCreate(page, group);

		await openAdvanced(page);
		await chooseCurrency(page, 'SEK');
		await expect(rateValue(page)).toContainText('€0.0912');
		await amount(page).fill('100');
		await expect(page.getByText('€9.12 in the group currency')).toBeVisible();

		await page.getByRole('button', { name: 'Change the rate' }).click();
		await expect(rateField(page)).toBeFocused();
		await expect(rateField(page)).toHaveValue('0.0912');
		await rateField(page).fill('0.1');
		await expect(page.getByText('€10.00 in the group currency')).toBeVisible();
		const count = asked.length;
		await page.getByLabel('Date').fill('2026-02-02');
		await page.waitForTimeout(600);
		expect(asked.length).toBe(count);
		await expect(rateField(page)).toHaveValue('0.1');

		await page.getByRole('button', { name: 'Look up the rate again' }).click();
		await expect(rateValue(page)).toContainText('€0.0912');
		await expect(rateField(page)).toHaveCount(0);
		expect(asked.at(-1)!.searchParams.get('date')).toBe('2026-02-02');
	});

	test('the one amount field keeps the typed number when its currency changes', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await answerRates(page, found(0.0912));
		await openCreate(page, group);

		await amount(page).fill('250');
		await openAdvanced(page);
		await chooseCurrency(page, 'SEK');
		await expect(amount(page)).toHaveValue('250.00');
		await expect(page.getByText('€22.80 in the group currency')).toBeVisible();
		await chooseCurrency(page, 'EUR');
		await expect(amount(page)).toHaveValue('250.00');
		await expect(page.getByText(/in the group currency/)).toHaveCount(0);
	});

	test('with no rate for the date, or no service, the rate is typed by hand', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await answerRates(page, { status: 200, body: [] });
		await openCreate(page, group);

		await openAdvanced(page);
		await chooseCurrency(page, 'SEK');
		await expect(page.getByTestId('rate-status')).toContainText('There is no rate for this date');
		await amount(page).fill('100');
		await rateField(page).fill('0,09');
		await expect(page.getByText('€9.00 in the group currency')).toBeVisible();

		await page.unroute('**/api/bananasplit/rates?*');
		await answerRates(page, {
			status: 502,
			body: { message: 'down', data: { rates: { code: 'ratesUnavailable' } } }
		});
		await chooseCurrency(page, 'EUR');
		await chooseCurrency(page, 'NOK');
		await expect(page.getByTestId('rate-status')).toContainText('could not be looked up');
	});

	test('says when the rate is from an earlier day', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await answerRates(page, found(0.0912, '2026-01-02'));
		await openCreate(page, group);
		await page.getByLabel('Date').fill('2026-01-04');
		await openAdvanced(page);
		await chooseCurrency(page, 'SEK');
		await expect(page.getByTestId('rate-status')).toContainText('This rate is from 2026-01-02');
	});

	test('asks for all three, and the group currency is the way back to none', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await answerRates(page, { status: 200, body: [] });
		await openCreate(page, group);

		await page.getByLabel('Title').fill('Taxi');
		await openAdvanced(page);
		await chooseCurrency(page, 'SEK');
		await amount(page).fill('100');
		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page.getByText('Enter the exchange rate.')).toBeVisible();

		await page.getByRole('combobox', { name: 'Currency' }).click();
		await page.getByRole('option', { name: /^EUR / }).click();
		await expect(rateField(page)).toHaveCount(0);
		await expect(amount(page)).toHaveValue('100.00');
		await expect(page.getByTestId('advanced-trigger')).toHaveAttribute('aria-expanded', 'true');
	});

	test('is hidden behind Advanced, and Advanced shows a dot while it is set and collapsed', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await answerRates(page, found(0.0912));
		await openCreate(page, group);

		await expect(page.getByRole('combobox', { name: 'Currency' })).toBeHidden();
		await openAdvanced(page);
		await expect(
			page
				.getByRole('group', { name: 'Other currency' })
				.getByRole('combobox', { name: 'Currency' })
		).toContainText('EUR');
		await expect(
			page.getByRole('group', { name: 'Repeats' }).getByRole('combobox', { name: 'Repeat' })
		).toBeVisible();
		await expect(page.getByLabel('Exchange rate')).toHaveCount(0);
		await chooseCurrency(page, 'SEK');
		await expect(page.getByTestId('advanced-dot')).toHaveCount(0);

		await page.getByTestId('advanced-trigger').click();
		await expect(page.getByRole('combobox', { name: 'Currency' })).toBeHidden();
		await expect(page.getByTestId('advanced-dot')).toBeVisible();

		await page.getByTestId('advanced-trigger').click();
		await expect(page.getByRole('combobox', { name: 'Currency' })).toContainText('SEK');
		await expect(rateValue(page)).toContainText('€0.0912');
	});

	test('opens Advanced when an expense in another currency is edited', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		const page = await as(owner);
		await createExpense(owner, group, {
			title: 'Abroad',
			amount: 901,
			paidBy: me,
			paidFor: [me],
			original: { amount: 10000, currency: 'USD', rate: 0.09 }
		});
		await answerRates(page, found(0.09));
		await openGroup(page, group);
		await editFromList(page, 'Abroad');
		await expect(page.getByTestId('advanced-trigger')).toHaveAttribute('aria-expanded', 'true');
		await expect(page.getByRole('combobox', { name: 'Currency' })).toContainText('USD');
	});

	test('on a phone, opening the currency list keeps the page where it is and the search unzoomed', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await page.setViewportSize({ width: 390, height: 500 });
		await answerRates(page, found(0.0912));
		await openCreate(page, group);
		await openAdvanced(page);

		const currency = page.getByRole('combobox', { name: 'Currency' });
		// Centred, clear of the sticky save bar, so the click itself does not scroll.
		await currency.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		const before = await page.evaluate(() => window.scrollY);
		expect(before).toBeGreaterThan(0);
		await currency.click();
		const search = page.getByPlaceholder('Search by name, code or symbol');
		await expect(search).toBeFocused();
		await expect(search).toBeInViewport();
		expect(await page.evaluate(() => window.scrollY)).toBe(before);
		// iOS zooms into a focused input smaller than 16px.
		expect(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBe(16);
	});

	test('is edited without recalculating the stored amount', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		const page = await as(owner);
		await createExpense(owner, group, {
			title: 'Imported',
			amount: 901,
			paidBy: me,
			paidFor: [me],
			original: { amount: 10000, currency: 'USD', rate: 0.09 }
		});
		await answerRates(page, found(0.09));
		await openGroup(page, group);
		await editFromList(page, 'Imported');

		await expect(amount(page)).toHaveValue('100.00');
		await expect(page.getByText('€9.01 in the group currency')).toBeVisible();
		await expect(rateValue(page)).toContainText('€0.09');
		await page.getByLabel('Title').fill('Imported again');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect
			.poll(async () => (await serverExpenses(owner, group.id))[0].title)
			.toBe('Imported again');
		expect((await serverExpenses(owner, group.id))[0]).toMatchObject({
			amount: 901,
			original_amount: 10000
		});
	});
});

test.describe('a reimbursement in another currency', () => {
	test('keeps the group amount and works out what to transfer', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const me = group.participants.find((p) => p.user)!.id;
		const pat = group.participants.find((p) => p.name === 'Pat')!.id;
		await createExpense(owner, group, {
			title: 'Dinner',
			amount: 9234,
			paidBy: pat,
			paidFor: [me, pat]
		});
		const page = await as(owner);
		await answerRates(page, found(0.9234));
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Balances' }).click();
		await page.getByRole('link', { name: 'Review' }).click();

		await expect(page.getByLabel('This is a reimbursement')).toBeChecked();
		await expect(amount(page)).toHaveValue('46.17');
		await openAdvanced(page);
		await chooseCurrency(page, 'USD');
		await expect(rateValue(page)).toContainText('€0.9234');
		await expect(page.getByText('To pay: $50.00')).toBeVisible();
		await expect(amount(page)).toHaveValue('46.17');

		await page.getByRole('button', { name: 'Add expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect
			.poll(
				async () => (await serverExpenses(owner, group.id)).filter((e) => e.is_reimbursement).length
			)
			.toBe(1);
		const reimbursement = (await serverExpenses(owner, group.id)).find((e) => e.is_reimbursement)!;
		expect(reimbursement).toMatchObject({
			amount: 4617,
			original_amount: 5000,
			original_currency: 'USD',
			conversion_rate: 0.9234
		});
	});
});

test.describe('settling up in another currency', () => {
	test('the one-click Settle up can pay in another currency at the looked-up rate', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
		await createExpense(owner, group, {
			title: 'Cabin',
			amount: 3000,
			paidBy: id('Ada'),
			paidFor: [id('Ada'), id('Bo')]
		});
		const page = await as(owner);
		const asked = await answerRates(page, found(0.0912));
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Balances' }).click();
		await page.getByTestId('suggestions').getByRole('button', { name: 'Settle up' }).click();

		const dialog = page.getByRole('alertdialog');
		await expect(dialog).toContainText('Bo paid Ada €15.00');
		await dialog.getByLabel('Pay in another currency').check();
		await dialog.getByRole('combobox', { name: 'Currency' }).click();
		await page.getByRole('option', { name: /^SEK / }).click();
		await expect(rateValue(dialog)).toContainText('€0.0912');
		expect(asked.at(-1)!.searchParams.get('base')).toBe('SEK');
		await expect(dialog.getByTestId('foreign-to-pay')).toContainText('164.47');

		await dialog.getByRole('button', { name: 'Settle up' }).click();
		await expect(dialog).toBeHidden();
		await expect(page.getByTestId('settled')).toBeVisible();

		await expect
			.poll(
				async () => (await serverExpenses(owner, group.id)).filter((e) => e.is_reimbursement).length
			)
			.toBe(1);
		const paid = (await serverExpenses(owner, group.id)).find((e) => e.is_reimbursement)!;
		expect(paid).toMatchObject({
			amount: 1500,
			original_amount: 16447,
			original_currency: 'SEK',
			conversion_rate: 0.0912,
			paid_by: id('Bo')
		});
	});

	test('without a rate it asks for one, and still records in the group currency when left alone', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: ['Ada', 'Bo'] });
		const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
		await createExpense(owner, group, {
			title: 'Cabin',
			amount: 3000,
			paidBy: id('Ada'),
			paidFor: [id('Ada'), id('Bo')]
		});
		const page = await as(owner);
		await answerRates(page, { status: 200, body: [] });
		await openGroup(page, group);
		await page.getByRole('link', { name: 'Balances' }).click();
		await page.getByTestId('suggestions').getByRole('button', { name: 'Settle up' }).click();

		const dialog = page.getByRole('alertdialog');
		await dialog.getByLabel('Pay in another currency').check();
		await dialog.getByRole('combobox', { name: 'Currency' }).click();
		await page.getByRole('option', { name: /^SEK / }).click();
		await expect(dialog.getByTestId('rate-status')).toContainText('no rate for this date');
		await dialog.getByRole('button', { name: 'Settle up' }).click();
		await expect(dialog).toContainText('This payment could not be recorded.');
		await expect(rateField(dialog)).toHaveAttribute('aria-invalid', 'true');

		await rateField(dialog).fill('0.1');
		await expect(dialog.getByTestId('foreign-to-pay')).toContainText('150.00');
		await dialog.getByLabel('Pay in another currency').uncheck();
		await dialog.getByRole('button', { name: 'Settle up' }).click();
		await expect(dialog).toBeHidden();
		await expect
			.poll(
				async () => (await serverExpenses(owner, group.id)).filter((e) => e.is_reimbursement).length
			)
			.toBe(1);
		expect((await serverExpenses(owner, group.id)).find((e) => e.is_reimbursement)).toMatchObject({
			amount: 1500,
			original_currency: ''
		});
	});
});
