import { createGroup, createUser, groupOf, participantsOf, unique } from './api.js';
import { expect, pathOf, test } from './fixtures.js';

test.describe('invite links', () => {
	test('an anonymous visitor signs in and lands back on the invite', async ({ page, user }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		await page.goto(`/invite/${group.inviteKey}`);
		await expect(page).toHaveURL((u) => u.pathname === '/sign-in');
		expect(new URL(page.url()).searchParams.get('next')).toBe(`/invite/${group.inviteKey}`);

		await page.getByLabel('Email').fill(user.email);
		await page.getByLabel('Password').fill(user.password);
		await page.getByRole('button', { name: 'Sign in' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/invite/${group.inviteKey}`);
		await expect(page.getByRole('heading', { name: `Join ${group.name}` })).toBeVisible();
	});

	test('claims an existing guest participant', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const guest = await createUser();
		const page = await as(guest);

		await page.goto(`/invite/${group.inviteKey}`);
		await expect(page.getByRole('heading', { name: `Join ${group.name}` })).toBeVisible();
		await expect(page.getByRole('radio', { name: owner.name })).toHaveCount(0);
		await page.getByRole('radio', { name: 'Pat' }).click();
		await page.getByRole('button', { name: 'Join group' }).click();

		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await expect(page.getByRole('heading', { name: group.name })).toBeVisible();

		const record = await groupOf(owner, group.id);
		expect(record?.members).toContain(guest.id);
	});

	test('joins as a new participant under the chosen name', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const joiner = await createUser();
		const page = await as(joiner);
		const name = unique('Newcomer');

		await page.goto(`/invite/${group.inviteKey}`);
		await page.getByRole('radio', { name: "I'm not on the list" }).click();
		await page.getByLabel('Your name in this group').fill(name);
		await page.getByRole('button', { name: 'Join group' }).click();

		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await page.goto(`/groups/${group.id}/settings`);
		await expect(page.getByRole('button', { name: `Remove ${name}` })).toBeVisible();
	});

	test('joins without a participant and is not asked who they are', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const bot = await createUser();
		const page = await as(bot);

		await page.goto(`/invite/${group.inviteKey}`);
		await page.getByRole('radio', { name: "I don't need a participant" }).click();
		await page.getByRole('button', { name: 'Join group' }).click();

		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
		await page.getByRole('link', { name: 'Settings' }).click();
		await expect(page.getByText('No participant yet')).toBeVisible();
		await expect(page.getByRole('alertdialog')).toHaveCount(0);

		expect((await groupOf(owner, group.id))?.members).toContain(bot.id);
		const participants = await participantsOf(owner, group.id);
		expect(participants.map((p) => p.name).sort()).toEqual([owner.name, 'Pat'].sort());
		expect(participants.some((p) => p.user === bot.id)).toBe(false);
	});

	test('a name that is taken is refused with a field error', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const page = await as(await createUser());

		await page.goto(`/invite/${group.inviteKey}`);
		await page.getByRole('radio', { name: "I'm not on the list" }).click();
		await page.getByLabel('Your name in this group').fill('pat');
		await page.getByRole('button', { name: 'Join group' }).click();

		await expect(page.getByText('Someone in the group already has this name.')).toBeVisible();
		expect(pathOf(page)).toBe(`/invite/${group.inviteKey}`);
	});

	test('a member opening the link again is not added twice', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);

		await page.goto(`/invite/${group.inviteKey}`);
		await expect(
			page.getByRole('heading', { name: `You're already in ${group.name}` })
		).toBeVisible();
		await page.getByRole('link', { name: 'Open the group' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);

		const record = await groupOf(owner, group.id);
		expect(record?.members).toEqual([owner.id]);
	});

	test('a link that does not exist says so', async ({ as, user }) => {
		const page = await as(user);
		await page.goto('/invite/not-a-real-invite-key');
		await expect(
			page.getByRole('heading', { name: "This invite link doesn't work" })
		).toBeVisible();
	});

	test('a new link from the owner ends the old one', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const ownerPage = await as(owner);
		const guestPage = await as(await createUser());

		await ownerPage.goto('/groups');
		await ownerPage.getByRole('link', { name: group.name }).click();
		await ownerPage.getByRole('link', { name: 'Settings' }).click();
		await ownerPage.getByRole('button', { name: 'New link' }).click();
		await ownerPage.getByRole('button', { name: 'Create new link' }).click();
		await expect(ownerPage.getByRole('textbox', { name: 'Invite link' })).not.toHaveValue(
			new RegExp(`${group.inviteKey}$`)
		);

		await guestPage.goto(`/invite/${group.inviteKey}`);
		await expect(
			guestPage.getByRole('heading', { name: "This invite link doesn't work" })
		).toBeVisible();
	});
});
