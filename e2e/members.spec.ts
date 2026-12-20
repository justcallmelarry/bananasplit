import { createGroup, createUser, groupOf } from './api.js';
import { expect, test } from './fixtures.js';
import { memberAction, openSettings } from './pages.js';

async function joinAs(
	page: import('@playwright/test').Page,
	inviteKey: string,
	participant: string
) {
	await page.goto(`/invite/${inviteKey}`);
	await page.getByRole('radio', { name: participant }).click();
	await page.getByRole('button', { name: 'Join group' }).click();
	await expect(page).toHaveURL((u) => /^\/groups\/[^/]+\/expenses$/.test(u.pathname));
}

test.describe('members', () => {
	test('the owner removes a member, who then loses access', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const member = await createUser();
		const memberPage = await as(member);
		await joinAs(memberPage, group.inviteKey, 'Pat');

		const ownerPage = await as(owner);
		await openSettings(ownerPage, group);
		await memberAction(ownerPage, 'Pat', 'Remove from group', 'Remove');
		await expect(ownerPage.getByRole('button', { name: 'Actions for Pat' })).toHaveCount(0);

		expect((await groupOf(owner, group.id))?.members).toEqual([owner.id]);
		expect(await groupOf(member, group.id)).toBeNull();
		await memberPage.goto('/groups');
		await expect(memberPage.getByRole('link', { name: group.name })).toHaveCount(0);
	});

	test('the owner hands the group over and loses the owner-only controls', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const member = await createUser();
		await joinAs(await as(member), group.inviteKey, 'Pat');

		const ownerPage = await as(owner);
		await openSettings(ownerPage, group);
		await expect(ownerPage.getByRole('button', { name: 'Leave', exact: true })).toBeDisabled();
		await memberAction(ownerPage, 'Pat', 'Make owner', 'Make owner');
		await expect(ownerPage.getByRole('button', { name: 'Leave', exact: true })).toBeEnabled();
		await expect(ownerPage.getByRole('button', { name: 'New link' })).toHaveCount(0);

		expect((await groupOf(owner, group.id))?.owner).toBe(member.id);
	});

	test('a member can stay without a participant after "Change who I am"', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const member = await createUser();
		const page = await as(member);
		await joinAs(page, group.inviteKey, 'Pat');
		await page.getByRole('link', { name: 'Settings' }).click();

		await memberAction(page, 'Pat', 'Change who I am', 'Unlink');
		const picker = page.getByRole('alertdialog', { name: 'Who are you in this group?' });
		await expect(picker).toBeVisible();
		await picker.getByRole('button', { name: 'Not now' }).click();
		await expect(picker).toHaveCount(0);
		await expect(page.getByText('No participant yet')).toBeVisible();

		await page.reload();
		await expect(page.getByText('No participant yet')).toBeVisible();
		await expect(picker).toHaveCount(0);
		expect((await groupOf(owner, group.id))?.members).toContain(member.id);
	});

	test('a member who is not the owner cannot manage members', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const member = await createUser();
		const page = await as(member);
		await joinAs(page, group.inviteKey, 'Pat');
		await page.getByRole('link', { name: 'Settings' }).click();

		await expect(page.getByRole('button', { name: `Actions for ${owner.name}` })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'New link' })).toHaveCount(0);
	});
});
