import type { Page } from '@playwright/test';
import { createUser, unique } from './api.js';
import { PASSWORD } from './env.js';
import { expect, pathOf, test } from './fixtures.js';
import { appLink, waitForMail } from './mail.js';

async function register(page: Page, email: string, name = 'Rita Registrant') {
	await page.goto('/register');
	await page.getByLabel('Name').fill(name);
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
	await page.getByLabel('Confirm password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Create account' }).click();
}

async function signIn(page: Page, email: string, password: string) {
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('registration and verification', () => {
	test('registers, verifies by the mailed link and lands in the app', async ({ page }) => {
		const email = `${unique('reg')}@e2e.test`;
		await register(page, email);
		await expect(page).toHaveURL(/\/verify-email/);
		await expect(page.getByText(`We sent a link to ${email}`)).toBeVisible();

		const mail = await waitForMail(email, /Verify/);
		await page.goto(appLink(mail, 'confirm-verification'));
		await expect(page.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();
		await page.getByRole('link', { name: 'Continue' }).click();
		await expect(page).toHaveURL(/\/groups$/);
		await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible();
	});

	test('the link works on another device, and the first one carries on from there', async ({
		page,
		browser
	}) => {
		const email = `${unique('device')}@e2e.test`;
		await register(page, email);
		const mail = await waitForMail(email, /Verify/);

		const other = await browser.newContext();
		const otherPage = await other.newPage();
		await otherPage.goto(appLink(mail, 'confirm-verification'));
		await expect(otherPage.getByRole('heading', { name: 'Email confirmed' })).toBeVisible();
		await expect(otherPage.getByRole('link', { name: 'Sign in' })).toBeVisible();
		await other.close();

		await page.getByRole('button', { name: "I've confirmed my email" }).click();
		await expect(page).toHaveURL(/\/groups$/);
	});

	test('a bad verification token says the link has expired', async ({ page }) => {
		await page.goto('/confirm-verification/not-a-real-token');
		await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
	});

	test('an unverified account waits on /verify-email and remembers where it was going', async ({
		page
	}) => {
		const user = await createUser({ verified: false });
		await page.goto('/sign-in?next=/groups/new');
		await signIn(page, user.email, user.password);
		await expect(page).toHaveURL(/\/verify-email\?/);
		expect(new URL(page.url()).searchParams.get('next')).toBe('/groups/new');
		expect(await page.evaluate(() => localStorage.getItem('bananasplit:pending-next'))).toBe(
			'/groups/new'
		);
	});
});

test.describe('signing in and out', () => {
	test('an anonymous visit goes to sign-in with next, and never shows the app', async ({
		page
	}) => {
		await page.goto('/groups');
		await expect(page).toHaveURL(/\/sign-in\?next=\/groups$/);
		await expect(page.getByRole('button', { name: 'User menu' })).toHaveCount(0);
	});

	test('wrong password and unknown email get the same message and clear the password', async ({
		page
	}) => {
		const user = await createUser();
		await page.goto('/sign-in');
		await signIn(page, user.email, 'definitely-wrong-1');
		await expect(page.getByText('Invalid email or password.')).toBeVisible();
		await expect(page.getByLabel('Password')).toHaveValue('');

		await signIn(page, `${unique('nobody')}@e2e.test`, 'definitely-wrong-1');
		await expect(page.getByText('Invalid email or password.')).toBeVisible();
		await expect(page.getByLabel('Password')).toHaveValue('');
	});

	test('keeps the session over a reload and signing out clears it', async ({ page }) => {
		const user = await createUser();
		await page.goto('/sign-in');
		await signIn(page, user.email, user.password);
		await expect(page).toHaveURL(/\/groups$/);
		await page.waitForLoadState('networkidle');

		await page.reload();
		await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible();
		expect(pathOf(page)).toBe('/groups');

		await page.getByRole('button', { name: 'User menu' }).click();
		await page.getByRole('menuitem', { name: 'Sign out' }).click();
		await expect(page).toHaveURL(/\/sign-in$/);
		expect(await page.evaluate(() => localStorage.getItem('pocketbase_auth'))).toBeNull();
	});

	test('follows a safe next after signing in', async ({ page }) => {
		const user = await createUser();
		await page.goto('/sign-in?next=%2Fgroups%2Fnew%3Fx%3D1');
		await signIn(page, user.email, user.password);
		await expect(page).toHaveURL(/\/groups\/new\?x=1$/);
	});

	for (const next of [
		'https://evil.com',
		'//evil.com',
		'/%09/evil.com',
		'/%5Cevil.com',
		'javascript:alert(1)'
	]) {
		test(`never redirects to ${next}`, async ({ page }) => {
			const user = await createUser();
			await page.goto(`/sign-in?next=${encodeURIComponent(next).replace(/%25/g, '%')}`);
			await signIn(page, user.email, user.password);
			await expect.poll(() => pathOf(page)).toBe('/groups');
			expect(new URL(page.url()).origin).toBe(new URL(page.url()).origin);
			expect(page.url()).not.toContain('evil.com');
		});
	}
});

test.describe('the session', () => {
	test('a forged token asks to sign in again and offers another account', async ({
		page,
		user
	}) => {
		await page.addInitScript(
			([record]) =>
				localStorage.setItem(
					'pocketbase_auth',
					JSON.stringify({
						token: 'eyJhbGciOiJIUzI1NiJ9.eyJpZCI6InguIn0.forged',
						record
					})
				),
			[user.record] as const
		);
		await page.goto('/groups');
		const dialog = page.getByRole('dialog', { name: 'Sign in again' });
		await expect(dialog).toBeVisible();
		expect(pathOf(page)).toBe('/groups');
		await dialog.getByRole('button', { name: 'Use a different account' }).click();
		await page.getByRole('button', { name: 'Discard and sign out' }).click();
		await expect(page).toHaveURL((u) => u.pathname === '/sign-in');
	});

	test('a refresh that cannot reach the server keeps the session', async ({ as, user }) => {
		const page = await as(user);
		await page.route('**/api/collections/users/auth-refresh', (route) =>
			route.abort('internetdisconnected')
		);
		await page.goto('/groups');
		await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible();
		await page.reload();
		await expect(page.getByRole('button', { name: 'User menu' })).toBeVisible();
		expect(pathOf(page)).toBe('/groups');
	});
});

test.describe('password reset', () => {
	test('request, confirm, sign in with the new password, old one rejected', async ({
		page,
		browser
	}) => {
		const user = await createUser();
		const fresh = 'a-brand-new-password-1';

		await page.goto('/sign-in');
		await page.getByLabel('Email').fill(user.email);
		await page.getByRole('link', { name: 'Forgot your password?' }).click();
		await expect(page.getByLabel('Email')).toHaveValue(user.email);
		await page.getByRole('button', { name: 'Send reset link' }).click();
		await expect(page.getByTestId('reset-sent')).toContainText('If there is an account');

		const mail = await waitForMail(user.email, /Reset/);
		await page.goto(appLink(mail, 'confirm-password-reset'));
		await page.getByLabel('New password', { exact: true }).fill(fresh);
		await page.getByLabel('Confirm new password').fill(fresh);
		await page.getByRole('button', { name: 'Change password' }).click();
		await expect(page).toHaveURL(/\/sign-in$/);
		await expect(page.getByText('Password changed. Sign in with your new password.')).toBeVisible();

		await signIn(page, user.email, user.password);
		await expect(page.getByText('Invalid email or password.')).toBeVisible();
		await signIn(page, user.email, fresh);
		await expect(page).toHaveURL(/\/groups$/);

		// The link works once.
		const other = await browser.newContext();
		const otherPage = await other.newPage();
		await otherPage.goto(appLink(mail, 'confirm-password-reset'));
		await otherPage.getByLabel('New password', { exact: true }).fill('another-password-2');
		await otherPage.getByLabel('Confirm new password').fill('another-password-2');
		await otherPage.getByRole('button', { name: 'Change password' }).click();
		await expect(otherPage.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
		await other.close();
	});

	test('an unknown address is told the same thing, and no mail goes out', async ({ page }) => {
		const ghost = `${unique('ghost')}@e2e.test`;
		await page.goto('/forgot-password');
		await page.getByLabel('Email').fill(ghost);
		await page.getByRole('button', { name: 'Send reset link' }).click();
		await expect(page.getByTestId('reset-sent')).toContainText('If there is an account');
		await page.waitForLoadState('networkidle');
		const response = await fetch(`http://127.0.0.1:2526/mails?to=${encodeURIComponent(ghost)}`);
		expect(await response.json()).toEqual([]);
	});

	test('a session from before the reset has to sign in again', async ({ as, page, user }) => {
		const signedIn = await as(user);
		await signedIn.goto('/groups');
		await expect(signedIn.getByRole('button', { name: 'User menu' })).toBeVisible();
		await signedIn.waitForLoadState('networkidle');

		await page.goto('/forgot-password');
		await page.getByLabel('Email').fill(user.email);
		await page.getByRole('button', { name: 'Send reset link' }).click();
		const mail = await waitForMail(user.email, /Reset/);
		await page.goto(appLink(mail, 'confirm-password-reset'));
		await page.getByLabel('New password', { exact: true }).fill('replaced-password-3');
		await page.getByLabel('Confirm new password').fill('replaced-password-3');
		await page.getByRole('button', { name: 'Change password' }).click();
		await expect(page).toHaveURL(/\/sign-in$/);

		await signedIn.reload();
		await expect(signedIn.getByRole('dialog').getByText('Sign in again')).toBeVisible();
	});
});
