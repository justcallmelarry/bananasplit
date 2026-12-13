import type { Page } from '@playwright/test';
import { createGroup, createUser, groupOf, unique, type TestGroup, type TestUser } from './api.js';
import { PASSWORD } from './env.js';
import { expect, pathOf, test } from './fixtures.js';
import { appLink, inviteLink, mailsTo, waitForMail } from './mail.js';

async function sendInvitation(page: Page, group: TestGroup, address: string) {
	await page.goto(`/groups/${group.id}/settings`);
	await page.getByLabel('Invite by email').fill(address);
	await page.getByRole('button', { name: 'Send invitation' }).click();
	await expect(page.getByText(`Invitation sent to ${address}`)).toBeVisible();
	return inviteLink(await waitForMail(address, /invited you/));
}

async function joinAs(page: Page, group: TestGroup, name: string) {
	await expect(page.getByRole('heading', { name: `Join ${group.name}` })).toBeVisible();
	await page.getByRole('radio', { name: "I'm not on the list" }).click();
	await page.getByLabel('Your name in this group').fill(name);
	await page.getByRole('button', { name: 'Join group' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
}

async function setup() {
	const owner = await createUser();
	const group = await createGroup(owner, { name: unique('Trip') });
	return { owner, group };
}

const joined = async (owner: TestUser, group: TestGroup, user: { id: string }) =>
	(await groupOf(owner, group.id))?.members.includes(user.id);

test.describe('invitations by email', () => {
	test('someone without an account registers with the address filled in, verifies, and joins', async ({
		as,
		page: visitor
	}) => {
		const { owner, group } = await setup();
		const address = `${unique('newcomer')}@e2e.test`;
		const link = await sendInvitation(await as(owner), group, address);
		expect(link).toContain(`/invite/${group.inviteKey}?email=`);

		await visitor.goto(link);
		await expect(visitor).toHaveURL((u) => u.pathname === '/sign-in');
		await expect(visitor.getByLabel('Email')).toHaveValue(address);

		await visitor.getByRole('link', { name: 'Create an account' }).click();
		await expect(visitor).toHaveURL((u) => u.pathname === '/register');
		await expect(visitor.getByLabel('Email')).toHaveValue(address);
		await visitor.getByLabel('Name').fill('Nina Newcomer');
		await visitor.getByLabel('Password', { exact: true }).fill(PASSWORD);
		await visitor.getByLabel('Confirm password').fill(PASSWORD);
		await visitor.getByRole('button', { name: 'Create account' }).click();

		const verification = await waitForMail(address, /Verify/);
		await visitor.goto(appLink(verification, 'confirm-verification'));
		await visitor.getByRole('link', { name: 'Continue' }).click();
		await expect(visitor).toHaveURL((u) => u.pathname === `/invite/${group.inviteKey}`);

		await joinAs(visitor, group, 'Nina');
		const record = await groupOf(owner, group.id);
		expect(record?.members).toHaveLength(2);
	});

	test('a signed-out user with an account signs in with the address filled in and joins', async ({
		as,
		page: visitor
	}) => {
		const { owner, group } = await setup();
		const existing = await createUser();
		const link = await sendInvitation(await as(owner), group, existing.email);

		await visitor.goto(link);
		await expect(visitor).toHaveURL((u) => u.pathname === '/sign-in');
		await expect(visitor.getByLabel('Email')).toHaveValue(existing.email);
		await visitor.getByLabel('Password').fill(existing.password);
		await visitor.getByRole('button', { name: 'Sign in' }).click();
		await expect(visitor).toHaveURL((u) => u.pathname === `/invite/${group.inviteKey}`);

		await joinAs(visitor, group, 'Eva');
		expect(await joined(owner, group, existing)).toBe(true);
	});

	test('a signed-in user with an account goes straight to the invitation', async ({ as }) => {
		const { owner, group } = await setup();
		const existing = await createUser();
		const link = await sendInvitation(await as(owner), group, existing.email);

		const page = await as(existing);
		await page.goto(link);
		expect(pathOf(page)).toBe(`/invite/${group.inviteKey}`);
		await joinAs(page, group, 'Sam');
		expect(await joined(owner, group, existing)).toBe(true);
	});

	test('refuses an address that is not one, and sends nothing for a member who is already in', async ({
		as
	}) => {
		const { owner, group } = await setup();
		const page = await as(owner);
		await page.goto(`/groups/${group.id}/settings`);

		await page.getByLabel('Invite by email').fill('not an address');
		await page.getByRole('button', { name: 'Send invitation' }).click();
		await expect(
			page.getByText('Enter a valid email address, like name@example.com.')
		).toBeVisible();

		await page.getByLabel('Invite by email').fill(owner.email);
		await page.getByRole('button', { name: 'Send invitation' }).click();
		await expect(page.getByText(`Invitation sent to ${owner.email}`)).toBeVisible();
		expect((await mailsTo(owner.email)).filter((mail) => /invited you/.test(mail.subject))).toEqual(
			[]
		);
	});
});
