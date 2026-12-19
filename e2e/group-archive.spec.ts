import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	joinGroup,
	participantsOf,
	unique
} from './api.js';
import { expect, test } from './fixtures.js';
import { openSettings } from './pages.js';

const card = (page: Page) => page.getByTestId('global-balance');
const archived = (page: Page) => page.getByTestId('archived-groups');

test.describe('archiving a group', () => {
	test('leaves the total balance and moves to Archived for everyone; only the owner can undo it', async ({
		as
	}) => {
		const owner = await createUser();
		const member = await createUser();
		const name = unique('Trip');
		const group = await createGroup(owner, {
			name,
			participants: ['Ada'],
			currency: { symbol: '€', code: 'EUR' }
		});
		await joinGroup(member, group, 'Mia');
		const people = await participantsOf(owner, group.id);
		const ada = people.find((p) => p.name === 'Ada')!.id;
		const mia = people.find((p) => p.name === 'Mia')!.id;
		await createExpense(owner, group, {
			title: 'Cabin',
			amount: 3000,
			paidBy: ada,
			paidFor: [ada, mia]
		});

		const ownerPage = await as(owner);
		const memberPage = await as(member);
		await ownerPage.goto('/groups');
		await memberPage.goto('/groups');
		await expect(card(ownerPage)).toContainText('+€15.00');
		await expect(card(memberPage)).toContainText('-€15.00');
		await expect(archived(ownerPage)).toHaveCount(0);

		await openSettings(ownerPage, group);
		await ownerPage.getByRole('button', { name: 'Archive', exact: true }).click();
		const dialog = ownerPage.getByRole('alertdialog');
		await expect(dialog).toContainText('not settled');
		await dialog.getByRole('button', { name: 'Archive group' }).click();
		const banner = ownerPage.getByTestId('archived-banner');
		await expect(banner).toBeVisible();
		await expect(banner.getByRole('button', { name: 'Unarchive' })).toBeVisible();

		for (const page of [ownerPage, memberPage]) {
			await page.goto('/groups');
			await expect(archived(page)).toBeVisible();
			await expect(card(page)).toHaveCount(0);
			await archived(page).getByText('Archived (1)').click();
			await expect(archived(page).getByRole('link', { name })).toBeVisible();
		}

		await memberPage.goto(`/groups/${group.id}/settings`);
		await expect(memberPage.getByTestId('archived-banner')).toBeVisible();
		await expect(memberPage.getByRole('button', { name: 'Unarchive' })).toHaveCount(0);
		await expect(memberPage.getByRole('button', { name: 'Archive', exact: true })).toHaveCount(0);

		await ownerPage.goto(`/groups/${group.id}/expenses`);
		await ownerPage
			.getByTestId('archived-banner')
			.getByRole('button', { name: 'Unarchive' })
			.click();
		await expect(ownerPage.getByTestId('archived-banner')).toHaveCount(0);

		for (const [page, total] of [
			[ownerPage, '+€15.00'],
			[memberPage, '-€15.00']
		] as const) {
			await page.goto('/groups');
			await expect(card(page)).toContainText(total);
			await expect(archived(page)).toHaveCount(0);
		}
	});

	test('a group without balances archives without the warning, and the owner unarchives it from the list', async ({
		as
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { name: unique('Quiet'), participants: ['Ada', 'Bo'] });
		const page = await as(owner);
		await openSettings(page, group);
		await page.getByRole('button', { name: 'Archive', exact: true }).click();
		const dialog = page.getByRole('alertdialog');
		await expect(dialog).not.toContainText('not settled');
		await dialog.getByRole('button', { name: 'Archive group' }).click();
		await expect(page.getByTestId('archived-banner')).toBeVisible();

		await page.goto('/groups');
		await archived(page).getByText('Archived (1)').click();
		await archived(page).getByRole('button', { name: 'Unarchive' }).click();
		await expect(archived(page)).toHaveCount(0);
		await expect(page.getByRole('link', { name: group.name })).toBeVisible();
	});
});
