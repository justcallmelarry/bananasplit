import {
	accountOf,
	createGroup,
	createUser,
	groupExists,
	groupOf,
	joinGroup,
	unique
} from './api.js';
import { PASSWORD } from './env.js';
import { expect, test } from './fixtures.js';
import { appLink, waitForMail } from './mail.js';

const storedToken = (page: import('@playwright/test').Page) =>
	page.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth') ?? '{}').token as string);

const refreshStatus = (page: import('@playwright/test').Page, token: string) =>
	page.evaluate(
		async (value) =>
			(
				await fetch('/api/collections/users/auth-refresh', {
					method: 'POST',
					headers: { Authorization: value }
				})
			).status,
		token
	);

test.describe('profile', () => {
	test('changes the name on the account', async ({ as, user }) => {
		const page = await as(user);
		const name = unique('Renamed');
		await page.goto('/account');
		await page.getByLabel('Name').fill(name);
		await page.getByRole('button', { name: 'Save profile' }).click();
		await expect(page.getByText('Profile saved')).toBeVisible();
		await expect.poll(async () => (await accountOf(user.email, user.password))?.name).toBe(name);
	});

	test('refuses an empty name', async ({ as, user }) => {
		const page = await as(user);
		await page.goto('/account');
		await page.getByLabel('Name').fill('');
		await page.getByRole('button', { name: 'Save profile' }).click();
		await expect(page.getByText('Enter your name.')).toBeVisible();
	});
});

test.describe('email', () => {
	test('is changed by the mailed link and the password, and the same device stays signed in', async ({
		as,
		user,
		page: stranger
	}) => {
		const page = await as(user);
		const next = `${unique('moved')}@e2e.test`;
		await page.goto('/account');
		await page.getByLabel('New email address').fill(next);
		await page.getByRole('button', { name: 'Send confirmation link' }).click();
		await expect(page.getByTestId('email-change-sent')).toContainText(next);
		expect((await accountOf(user.email, user.password))?.email).toBe(user.email);

		const mail = await waitForMail(next, /Confirm your new/);
		await page.goto(appLink(mail, 'confirm-email-change'));
		await expect(page.getByRole('heading', { name: 'Confirm your new email' })).toBeVisible();
		await page.getByLabel('Your password').fill('wrong-password-1');
		await page.getByRole('button', { name: 'Confirm new email' }).click();
		await expect(page.getByText('Wrong password.')).toBeVisible();
		await page.getByLabel('Your password').fill(user.password);
		await page.getByRole('button', { name: 'Confirm new email' }).click();
		await expect(page.getByRole('heading', { name: 'Email changed' })).toBeVisible();
		await expect(page.getByText(`You now sign in with ${next}`)).toBeVisible();

		expect(await accountOf(user.email, user.password)).toBeNull();
		expect((await accountOf(next, user.password))?.id).toBe(user.id);

		await stranger.goto('/sign-in');
		await stranger.getByLabel('Email').fill(next);
		await stranger.getByLabel('Password').fill(user.password);
		await stranger.getByRole('button', { name: 'Sign in' }).click();
		await expect(stranger).toHaveURL((u) => u.pathname === '/groups');
	});

	test('opened where nobody is signed in, it says to sign in with the new address', async ({
		as,
		user,
		page: anonymous
	}) => {
		const page = await as(user);
		const next = `${unique('away')}@e2e.test`;
		await page.goto('/account');
		await page.getByLabel('New email address').fill(next);
		await page.getByRole('button', { name: 'Send confirmation link' }).click();
		const mail = await waitForMail(next, /Confirm your new/);

		await anonymous.goto(appLink(mail, 'confirm-email-change'));
		await anonymous.getByLabel('Your password').fill(user.password);
		await anonymous.getByRole('button', { name: 'Confirm new email' }).click();
		await expect(anonymous.getByText('Sign in with your new address.')).toBeVisible();
		await anonymous.getByRole('link', { name: 'Sign in' }).click();
		await expect(anonymous).toHaveURL((u) => u.pathname === '/sign-in');
	});

	test('an address that is taken is refused', async ({ as, user }) => {
		const taken = await createUser();
		const page = await as(user);
		await page.goto('/account');
		await page.getByLabel('New email address').fill(taken.email);
		await page.getByRole('button', { name: 'Send confirmation link' }).click();
		await expect(page.getByText('Another account already uses this address.')).toBeVisible();
	});

	test('a link that is not valid says so', async ({ page }) => {
		await page.goto('/confirm-email-change/not-a-token');
		await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
	});
});

test.describe('password', () => {
	test('needs the current one, signs the other devices out and keeps this one', async ({
		as,
		user
	}) => {
		const here = await as(user);
		const elsewhere = await as(user);
		await here.goto('/account');
		await elsewhere.goto('/groups');
		await expect(elsewhere.getByRole('button', { name: 'User menu' })).toBeVisible();

		const fresh = 'a-brand-new-password-1';
		await here.getByLabel('Current password').fill('not-my-password');
		await here.getByLabel('New password', { exact: true }).fill(fresh);
		await here.getByLabel('Confirm new password').fill(fresh);
		await here.getByRole('button', { name: 'Change password' }).click();
		await expect(here.getByText('Wrong password.')).toBeVisible();

		await here.getByLabel('Current password').fill(user.password);
		await here.getByLabel('Confirm new password').fill(fresh);
		await here.getByRole('button', { name: 'Change password' }).click();
		await expect(
			here.getByText('Password changed. Your other devices were signed out.')
		).toBeVisible();

		expect(await accountOf(user.email, user.password)).toBeNull();
		expect((await accountOf(user.email, fresh))?.id).toBe(user.id);
		expect(await refreshStatus(here, await storedToken(here))).toBe(200);

		await elsewhere.reload();
		await expect(elsewhere.getByRole('dialog', { name: 'Sign in again' })).toBeVisible();
	});

	test('a new password that is too short is refused before anything is sent', async ({
		as,
		user
	}) => {
		const page = await as(user);
		await page.goto('/account');
		await page.getByLabel('Current password').fill(user.password);
		await page.getByLabel('New password', { exact: true }).fill('short');
		await page.getByLabel('Confirm new password').fill('short');
		await page.getByRole('button', { name: 'Change password' }).click();
		await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
	});
});

test.describe('the danger zone', () => {
	test('holds signing out everywhere and deleting the account, one row each', async ({
		as,
		user
	}) => {
		const page = await as(user);
		await page.goto('/account');
		const zone = page.getByTestId('danger-zone');
		await expect(zone.getByRole('heading')).toHaveText([
			'Sign out all other sessions',
			'Delete account'
		]);
		await expect(
			zone.getByRole('button', { name: 'Sign out', exact: true })
		).toHaveAccessibleDescription('Sign out all other sessions');
		await expect(
			zone.getByRole('button', { name: 'Delete', exact: true })
		).toHaveAccessibleDescription('Delete account');
		const widths = await zone
			.getByRole('button')
			.evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().width));
		expect(widths).toHaveLength(2);
		expect(widths[0]).toBe(widths[1]);
		await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toHaveCount(0);
	});
});

test.describe('sessions', () => {
	test('sign out everywhere ends the other devices and keeps this one', async ({ as, user }) => {
		const here = await as(user);
		const elsewhere = await as(user);
		await here.goto('/account');
		await elsewhere.goto('/groups');
		await expect(elsewhere.getByRole('button', { name: 'User menu' })).toBeVisible();
		const before = await storedToken(here);

		await here
			.getByTestId('danger-zone')
			.getByRole('button', { name: 'Sign out', exact: true })
			.click();
		const dialog = here.getByRole('dialog', { name: 'Sign out everywhere?' });
		await dialog.getByLabel('Your password').fill('not-my-password');
		await dialog.getByRole('button', { name: 'Sign out everywhere' }).click();
		await expect(dialog.getByText('Wrong password.')).toBeVisible();

		await dialog.getByLabel('Your password').fill(user.password);
		await dialog.getByRole('button', { name: 'Sign out everywhere' }).click();
		await expect(here.getByText('Signed out everywhere else')).toBeVisible();

		const after = await storedToken(here);
		expect(after).not.toBe(before);
		expect(await refreshStatus(here, after)).toBe(200);
		expect(await refreshStatus(here, before)).toBe(401);

		await elsewhere.reload();
		await expect(elsewhere.getByRole('dialog', { name: 'Sign in again' })).toBeVisible();
	});
});

test.describe('deleting the account', () => {
	test('asks for the password, schedules the deletion and leaves every group as it was', async ({
		as,
		page: anonymous
	}) => {
		const leaver = await createUser();
		const friend = await createUser();
		const alone = await createGroup(leaver, { name: unique('Alone'), participants: [leaver.name] });
		const shared = await createGroup(leaver, {
			name: unique('Shared'),
			participants: [leaver.name, 'Pat']
		});
		await joinGroup(friend, shared, friend.name);

		const page = await as(leaver);
		await page.goto('/groups');
		await expect(page.getByRole('link', { name: shared.name })).toBeVisible();
		await page.goto('/account');
		await page
			.getByTestId('danger-zone')
			.getByRole('button', { name: 'Delete', exact: true })
			.click();
		const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
		await expect(dialog.getByTestId('delete-account-groups')).toContainText(alone.name);
		await expect(dialog.getByTestId('delete-account-groups')).not.toContainText(shared.name);

		await dialog.getByLabel('Your password').fill('not-my-password');
		await dialog.getByRole('button', { name: 'Delete account' }).click();
		await expect(dialog.getByText('Wrong password.')).toBeVisible();
		expect(await accountOf(leaver.email, PASSWORD)).not.toBeNull();

		await dialog.getByLabel('Your password').fill(leaver.password);
		await dialog.getByRole('button', { name: 'Delete account' }).click();
		await expect(page).toHaveURL((u) => u.pathname === '/landing');
		await expect(page.getByText(/Your account will be removed on/)).toBeVisible();

		expect(await accountOf(leaver.email, leaver.password)).toBeNull();
		expect(await groupExists(alone.id)).toBe(true);
		const kept = await groupOf(friend, shared.id);
		expect(kept?.owner).toBe(leaver.id);
		expect(kept?.members).toContain(leaver.id);

		await anonymous.goto('/sign-in');
		await anonymous.getByLabel('Email').fill(leaver.email);
		await anonymous.getByLabel('Password').fill(leaver.password);
		await anonymous.getByRole('button', { name: 'Sign in' }).click();
		await expect(anonymous.getByTestId('scheduled-account')).toContainText(
			'scheduled for deletion'
		);
		await expect(anonymous.getByText('Invalid email or password.')).toBeHidden();
	});

	test('is restored from the sign-in page with the password', async ({ as, page: anonymous }) => {
		const user = await createUser();
		const page = await as(user);
		await page.goto('/account');
		await page
			.getByTestId('danger-zone')
			.getByRole('button', { name: 'Delete', exact: true })
			.click();
		const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
		await dialog.getByLabel('Your password').fill(user.password);
		await dialog.getByRole('button', { name: 'Delete account' }).click();
		await expect(page).toHaveURL((u) => u.pathname === '/landing');

		await anonymous.goto('/sign-in');
		await anonymous.getByLabel('Email').fill(user.email);
		await anonymous.getByLabel('Password').fill(user.password);
		await anonymous.getByRole('button', { name: 'Sign in' }).click();
		await anonymous.getByRole('button', { name: 'Restore my account' }).click();
		await expect(anonymous).toHaveURL((u) => u.pathname === '/groups');
		expect(await accountOf(user.email, user.password)).not.toBeNull();
	});

	test('is restored once from the mailed link', async ({ as, page: anonymous }) => {
		const user = await createUser();
		const page = await as(user);
		await page.goto('/account');
		await page
			.getByTestId('danger-zone')
			.getByRole('button', { name: 'Delete', exact: true })
			.click();
		const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
		await dialog.getByLabel('Your password').fill(user.password);
		await dialog.getByRole('button', { name: 'Delete account' }).click();
		await expect(page).toHaveURL((u) => u.pathname === '/landing');

		const mail = await waitForMail(user.email, /scheduled for deletion/);
		const link = appLink(mail, 'restore-account');
		await anonymous.goto(link);
		await anonymous.getByRole('button', { name: 'Restore my account' }).click();
		await expect(anonymous.getByRole('heading', { name: 'Account restored' })).toBeVisible();
		expect(await accountOf(user.email, user.password)).not.toBeNull();

		await anonymous.goto(link);
		await anonymous.getByRole('button', { name: 'Restore my account' }).click();
		await expect(anonymous.getByRole('heading', { name: 'This link has expired' })).toBeVisible();
	});
});

test.describe('version', () => {
	test("links the user menu to the running version's release notes", async ({ as, user }) => {
		const { version } = (await import('../package.json', { with: { type: 'json' } })).default;
		const page = await as(user);
		await page.goto('/groups');
		await page.getByTestId('user-menu').click();
		const link = page.getByRole('menuitem', { name: `Release notes for bananasplit v${version}` });
		await expect(link).toHaveText(`bananasplit v${version} · Release notes`);
		await expect(link).toHaveAttribute(
			'href',
			`https://github.com/justcallmelarry/bananasplit/releases/tag/v${version}`
		);
		await expect(link).toHaveAttribute('target', '_blank');
	});
});
