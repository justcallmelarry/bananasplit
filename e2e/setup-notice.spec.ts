import { expect, test } from '@playwright/test';

// The suite's server has an administrator, so the server's answer is replaced to see the notice.
async function withSetupPending(page: import('@playwright/test').Page, pending: boolean) {
	await page.route('**/api/bananasplit/config', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		await route.fulfill({ response, json: { ...body, setupPending: pending } });
	});
}

test.describe('setup notice', () => {
	test('shows on the landing and sign-in pages while no administrator exists, and nowhere else', async ({
		page
	}) => {
		await withSetupPending(page, true);
		for (const path of ['/landing', '/sign-in']) {
			await page.goto(path);
			await expect(page.getByTestId('setup-notice')).toContainText('Setup is not finished');
		}
		await page.goto('/register');
		await expect(page.getByRole('heading', { name: /create|register|sign up/i })).toBeVisible();
		await expect(page.getByTestId('setup-notice')).toHaveCount(0);
	});

	test('has room below it, on the landing page too where the hero reaches up to the header', async ({
		page
	}) => {
		await withSetupPending(page, true);
		for (const path of ['/landing', '/sign-in']) {
			await page.goto(path);
			const alert = page.getByTestId('setup-notice').getByRole('alert');
			await expect(alert).toBeVisible();
			const box = (await alert.boundingBox())!;
			const gap = await page
				.locator('main > :first-child')
				.evaluate((el, bottom) => el.getBoundingClientRect().top - bottom, box.y + box.height);
			expect(gap, path).toBeGreaterThanOrEqual(16);
		}
	});

	test('is not there once an administrator exists', async ({ page }) => {
		await page.goto('/landing');
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(page.getByTestId('setup-notice')).toHaveCount(0);
	});
});
