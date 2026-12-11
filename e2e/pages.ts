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
