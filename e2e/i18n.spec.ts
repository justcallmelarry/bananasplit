import type { Page } from '@playwright/test';
import { accountOf } from './api.js';
import { expect, test } from './fixtures.js';
import { chooseLanguage } from './pages.js';

const htmlAttribute = (page: Page, name: string) =>
	page.evaluate((attribute) => document.documentElement.getAttribute(attribute), name);

test.describe('language', () => {
	test('switches without a reload, is remembered on the device and goes to the account', async ({
		as,
		user
	}) => {
		const page = await as(user);
		await page.goto('/groups');
		await expect(
			page.getByRole('link', { name: 'Groups' }).or(page.getByRole('button', { name: 'Groups' }))
		).toBeVisible();
		await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));

		await chooseLanguage(page, 'Suomi');
		await expect(page.getByRole('link', { name: 'Ryhmät' })).toBeVisible();
		expect(await htmlAttribute(page, 'lang')).toBe('fi');
		expect(await htmlAttribute(page, 'dir')).toBe('ltr');
		expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);

		await expect.poll(async () => (await accountOf(user.email, user.password))?.locale).toBe('fi');

		await page.reload();
		await expect(page.getByRole('link', { name: 'Ryhmät' })).toBeVisible();
		expect(await htmlAttribute(page, 'lang')).toBe('fi');
	});

	test('is chosen from the user menu, not the top bar, once signed in', async ({ as, user }) => {
		const page = await as(user);
		await page.goto('/groups');
		await expect(page.getByTestId('user-menu')).toBeVisible();
		await expect(page.getByTestId('locale-switcher')).toHaveCount(0);

		await page.getByTestId('user-menu').click();
		await page.getByTestId('language-menu-item').click();
		await expect(page.getByRole('dialog')).toBeVisible();
		await expect(page.getByTestId('locale-switcher')).toBeVisible();
	});

	test('the account page offers the same choice', async ({ as, user }) => {
		const page = await as(user);
		await page.goto('/account');
		await page.locator('#profile-language').click();
		await page.getByRole('option', { name: 'Svenska' }).click();
		await expect.poll(() => htmlAttribute(page, 'lang')).toBe('sv');
		await expect.poll(async () => (await accountOf(user.email, user.password))?.locale).toBe('sv');
	});

	test('a right-to-left language flips the layout', async ({ as, user }) => {
		const page = await as(user);
		await page.goto('/groups');
		const logo = page.getByRole('link', { name: 'bananasplit' }).first();
		const menu = page.getByRole('button', { name: 'User menu' });
		const before = [await logo.boundingBox(), await menu.boundingBox()];
		expect(before[0]!.x).toBeLessThan(before[1]!.x);

		await chooseLanguage(page, 'العربية');
		await expect.poll(() => htmlAttribute(page, 'dir')).toBe('rtl');
		expect(await htmlAttribute(page, 'lang')).toBe('ar');
		const after = [await logo.boundingBox(), await menu.boundingBox()];
		expect(after[0]!.x).toBeGreaterThan(after[1]!.x);
	});

	test('an anonymous visitor gets the browser language, and the choice is kept', async ({
		browser
	}) => {
		const context = await browser.newContext({ locale: 'fi-FI' });
		const page = await context.newPage();
		await page.goto('/sign-in');
		await expect.poll(() => htmlAttribute(page, 'lang')).toBe('fi');

		await chooseLanguage(page, 'English');
		await expect.poll(() => htmlAttribute(page, 'lang')).toBe('en-US');
		await page.reload();
		await expect.poll(() => htmlAttribute(page, 'lang')).toBe('en-US');
		await context.close();
	});
});
