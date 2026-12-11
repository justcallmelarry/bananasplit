import { expect, pathOf, test } from './fixtures.js';

test.describe('landing page and entry redirect', () => {
	test('/ sends a visitor without a session to the landing page', async ({ page }) => {
		await page.goto('/');
		await expect(page).toHaveURL((u) => u.pathname === '/landing');
		await expect(
			page.getByRole('heading', { level: 1, name: 'Share expenses with friends and family' })
		).toBeVisible();
		await expect(
			page.getByRole('heading', { level: 2, name: 'Everything a shared budget needs' })
		).toBeVisible();
		await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute(
			'href',
			/\/sign-in/
		);
		await expect(page.getByRole('link', { name: 'Create account' }).first()).toHaveAttribute(
			'href',
			/\/register/
		);

		await page.getByRole('link', { name: 'Create account' }).first().click();
		await expect(page).toHaveURL((u) => u.pathname === '/register');
	});

	test('/ sends a signed-in user to their groups, and the landing page offers them', async ({
		as,
		user
	}) => {
		const page = await as(user);
		await page.goto('/');
		await expect(page).toHaveURL((u) => u.pathname === '/groups');

		await page.goto('/landing');
		expect(pathOf(page)).toBe('/landing');
		await page.getByRole('link', { name: 'Open your groups' }).first().click();
		await expect(page).toHaveURL((u) => u.pathname === '/groups');
	});
});

test.describe('installable app', () => {
	test('the manifest describes a standalone app with icons that load', async ({
		page,
		request
	}) => {
		await page.goto('/landing');
		const href = await page.locator('link[rel="manifest"]').getAttribute('href');
		expect(href).toBe('/manifest.webmanifest');

		const response = await request.get(href!);
		expect(response.ok()).toBe(true);
		const manifest = await response.json();
		expect(manifest).toMatchObject({
			name: 'bananasplit',
			start_url: '/',
			scope: '/',
			display: 'standalone'
		});
		expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(
			expect.arrayContaining(['192x192', '512x512'])
		);
		expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === 'maskable')).toBe(
			true
		);
		for (const icon of manifest.icons as { src: string; type: string }[]) {
			const image = await request.get(icon.src);
			expect(image.ok(), icon.src).toBe(true);
			expect(image.headers()['content-type']).toContain(icon.type);
		}
	});

	test('the service worker registers and takes control of the app', async ({ page }) => {
		await page.goto('/landing');
		await expect
			.poll(() =>
				page.evaluate(async () => {
					const registration = await navigator.serviceWorker.getRegistration();
					return registration?.active?.state ?? null;
				})
			)
			.toBe('activated');
		await page.reload();
		await expect
			.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
			.toBe(true);
	});
});
