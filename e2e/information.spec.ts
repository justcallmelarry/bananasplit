import type { Page } from '@playwright/test';
import { createGroup, createUser, type TestGroup } from './api.js';
import { expect, test } from './fixtures.js';
import { openGroup, openSettings } from './pages.js';

const openInformation = async (page: Page, group: TestGroup) => {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Information' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/information`);
};

const INFORMATION = [
	'Wifi password: bananas42',
	'Map: https://example.com/map?id=1, then www.example.org.',
	'Second line',
	'<img src=x onerror="window.__pwned = 1">',
	'javascript:window.__pwned=1',
	'[click](javascript:window.__pwned=1)'
].join('\n');

test.describe('group information', () => {
	test('shows the notes with line breaks and safe links, and nothing runs', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { information: INFORMATION });
		const page = await as(owner);
		await openInformation(page, group);

		const text = page.getByTestId('linked-text');
		await expect(text).toContainText('Wifi password: bananas42');
		await expect(text).toContainText('<img src=x onerror="window.__pwned = 1">');
		await expect(text.locator('img')).toHaveCount(0);

		const links = text.getByRole('link');
		await expect(links).toHaveCount(2);
		await expect(links.nth(0)).toHaveAttribute('href', 'https://example.com/map?id=1');
		await expect(links.nth(1)).toHaveAttribute('href', 'https://www.example.org/');
		await expect(links.nth(0)).toHaveAttribute('rel', /noopener/);
		await expect(links.nth(0)).toHaveAttribute('target', '_blank');
		for (const href of await links.evaluateAll((all) => all.map((a) => a.getAttribute('href')))) {
			expect(href).toMatch(/^https:\/\//);
		}

		const lines = (await text.innerText()).split('\n');
		expect(lines[0]).toBe('Wifi password: bananas42');
		expect(lines[2]).toBe('Second line');
		expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
			undefined
		);
	});

	test('a very long unbroken line does not widen the page', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { information: 'x'.repeat(5000) });
		const page = await as(owner);
		await page.setViewportSize({ width: 360, height: 700 });
		await openInformation(page, group);
		await expect(page.getByTestId('linked-text')).toBeVisible();
		const wider = await page.evaluate(() =>
			[...document.querySelectorAll('body *')]
				.filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
				.filter((el) => !el.closest('nav[aria-label]') || el.closest('header'))
				.map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute('class')).slice(0, 60)}`)
		);
		expect(wider).toEqual([]);
	});

	test('an empty group points to the settings', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openInformation(page, group);
		await expect(page.getByText('No information yet')).toBeVisible();
		await page.getByRole('link', { name: 'Open settings' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/settings`);
	});

	test('the settings form shows how much of the limit is used', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { information: 'Hello' });
		const page = await as(owner);
		await openSettings(page, group);
		await expect(page.getByText('5 of 10,000 characters.')).toBeVisible();
		await page.getByLabel('Information').fill('Hello there');
		await expect(page.getByText('11 of 10,000 characters.')).toBeVisible();
	});
});
