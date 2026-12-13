import { expect, type Page } from '@playwright/test';
import type { TestGroup } from './api.js';

/** Opens a group from the list, the way a person does, so the local mirror has it first. */
export async function openGroup(page: Page, group: Pick<TestGroup, 'id' | 'name'>) {
	await page.goto('/groups');
	await page.getByRole('link', { name: group.name }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/expenses`);
}

export async function openSettings(page: Page, group: Pick<TestGroup, 'id' | 'name'>) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Settings' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/settings`);
}

/** Runs one entry of a member's action menu and confirms the dialog it opens. */
export async function memberAction(page: Page, member: string, action: string, confirm: string) {
	await page.getByRole('button', { name: `Actions for ${member}` }).click();
	await page.getByRole('menuitem', { name: action }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: confirm, exact: true }).click();
}

export const recurringLink = (page: Page, group: Pick<TestGroup, 'id'>) =>
	page.locator(`a[href="/groups/${group.id}/information"]`);

export async function openRecurring(page: Page, group: Pick<TestGroup, 'id' | 'name'>) {
	await openGroup(page, group);
	await recurringLink(page, group).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/information`);
}

/** Runs an entry of the action menu of a row on the recurring list. */
export async function seriesAction(page: Page, title: string, action: string) {
	await page.getByRole('button', { name: `Actions for ${title}` }).click();
	await page.getByRole('menuitem', { name: action }).click();
}

export const seriesRows = (page: Page) => page.getByTestId('series-list').locator('li');

/** Opens the expense form's Advanced section, where recurrence and another currency live. */
export async function openAdvanced(page: Page) {
	const trigger = page.getByTestId('advanced-trigger');
	if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}

/**
 * Picks the interface language: through the user menu when signed in, from the header's switcher
 * on the public pages.
 */
export async function chooseLanguage(page: Page, language: string) {
	const menu = page.getByTestId('user-menu');
	const signedIn = (await menu.count()) > 0;
	if (signedIn) {
		await menu.click();
		await page.getByTestId('language-menu-item').click();
	}
	await page.getByTestId('locale-switcher').click();
	await page.getByRole('option', { name: language }).click();
	if (signedIn) {
		await page.getByTestId('locale-dialog-done').click();
		await expect(page.getByRole('dialog')).toBeHidden();
	}
}

/** Opens the group's settings from the group's tabs, as a person does (works offline too). */
export async function goToSettings(page: Page, group: Pick<TestGroup, 'id'>) {
	await page.getByRole('link', { name: 'Settings' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/settings`);
}
