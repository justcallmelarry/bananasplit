import type { Page } from '@playwright/test';
import {
	createExpense,
	createGroup,
	createUser,
	deleteExpense,
	joinGroup,
	type TestGroup
} from './api.js';
import { expect, test } from './fixtures.js';
import { openExpense } from './offline/actions.js';
import { memberAction, openGroup, openSettings } from './pages.js';

async function openActivity(page: Page, group: TestGroup) {
	await openGroup(page, group);
	await page.getByRole('link', { name: 'Activity' }).click();
	await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/activity`);
}

const entry = (page: Page, text: string | RegExp) =>
	page.getByTestId('activity-list').locator('li', { hasText: text });

test.describe('activity', () => {
	test('shows who did what, newest first, with links only to what still exists', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		const camp = await createExpense(owner, group, {
			title: 'Campsite',
			paidBy: me,
			paidFor: [me]
		});
		const lunch = await createExpense(owner, group, {
			title: 'Lunch',
			paidBy: me,
			paidFor: [me]
		});
		await deleteExpense(owner, group, lunch.id);
		await createExpense(owner, group, {
			title: 'Firewood',
			paidBy: me,
			paidFor: [me],
			expenseDate: '2026-02-05',
			recurrence: { rule: 'MONTHLY' }
		});
		const guest = await createUser();
		await joinGroup(guest, group, 'Pat');

		const page = await as(owner);
		await openActivity(page, group);

		const rows = page.getByTestId('activity-list').locator('li');
		await expect(rows.first()).toContainText('Pat joined the group');

		const created = entry(page, 'created the expense #1 Campsite');
		await expect(created).toContainText(owner.name);
		await expect(created.getByRole('link', { name: 'Campsite' })).toHaveAttribute(
			'href',
			`/groups/${group.id}/expenses/${camp.id}`
		);

		const deleted = entry(page, 'deleted the expense #2 Lunch');
		await expect(deleted).toBeVisible();
		// Deleting is soft (bananasplit#177): the title links to the deleted expense's page.
		await expect(deleted.getByRole('link', { name: 'Lunch' }).first()).toHaveAttribute(
			'href',
			/\/expenses\/[a-z0-9]{15}$/
		);
		await expect(entry(page, 'created the expense #2 Lunch')).toBeVisible();

		const started = entry(page, 'started the recurring expense #3 Firewood');
		await expect(started).toContainText('Every month on the 5th');
		await started.getByRole('link', { name: 'Recurring expense' }).click();
		await expect(page).toHaveURL((u) => u.pathname === `/groups/${group.id}/information`);
	});

	test('an edit lists what changed, the same on the expense and in the feed', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		await createExpense(owner, group, {
			title: 'Campsite',
			amount: 3000,
			notes: 'gate code 4711',
			paidBy: me,
			paidFor: group.participants.map((p) => p.id)
		});

		const page = await as(owner);
		await openGroup(page, group);
		await openExpense(page, 'Campsite');
		await page.getByTestId('expense-view-edit').click();
		await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('45');
		await page.getByLabel('Notes').fill('');
		await page.getByRole('button', { name: 'Save changes' }).click();
		await expect(page.getByTestId('expense-view')).toBeVisible();

		const lines = ['Amount: €30.00 → €45.00', 'Notes changed'];
		const history = page.getByTestId('expense-view-history');
		const edit = history.locator('li', { hasText: 'updated the expense' });
		await expect(edit.getByTestId('activity-changes')).toBeHidden();
		await edit.getByRole('button', { name: '2 changes' }).click();
		for (const line of lines) {
			await expect(edit.getByTestId('activity-changes')).toContainText(line);
		}
		await expect(history).not.toContainText('4711');
		await expect(history.locator('li', { hasText: 'created the expense' })).not.toContainText('→');

		await openActivity(page, group);
		const updated = entry(page, /updated the expense #\d+ Campsite/);
		await updated.getByRole('button', { name: '2 changes' }).click();
		for (const line of lines) {
			await expect(updated.getByTestId('activity-changes')).toContainText(line);
		}
		await expect(page.getByTestId('activity-list')).not.toContainText('4711');
	});

	test('a single change shows under the time without a toggle', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		await createExpense(owner, group, { title: 'Campsite', paidBy: me, paidFor: [me] });

		const page = await as(owner);
		await openGroup(page, group);
		await openExpense(page, 'Campsite');
		await page.getByTestId('expense-view-edit').click();
		await page.getByLabel('Title').fill('Camping');
		await page.getByRole('button', { name: 'Save changes' }).click();

		const edit = page
			.getByTestId('expense-view-history')
			.locator('li', { hasText: 'updated the expense' });
		await expect(edit.getByTestId('activity-changes')).toHaveText('Title: Campsite → Camping');
		await expect(edit.getByTestId('activity-changes-toggle')).toHaveCount(0);
		const time = await edit.locator('time').boundingBox();
		const changes = await edit.getByTestId('activity-changes').boundingBox();
		expect(time!.y).toBeLessThan(changes!.y);
	});

	test('records a new invite link and the freeing of a participant', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name] });
		const guest = await createUser();
		await joinGroup(guest, group, 'Pat');

		const page = await as(owner);
		await openSettings(page, group);
		await page.getByRole('button', { name: 'New link' }).click();
		await page.getByRole('button', { name: 'Create new link' }).click();
		await expect(page.getByText('New invite link created')).toBeVisible();
		await memberAction(page, 'Pat', 'Unlink participant', 'Unlink');

		await page.getByRole('link', { name: 'Activity' }).click();
		await expect(entry(page, 'created a new invite link')).toContainText(owner.name);
		await expect(entry(page, 'unlinked Pat from an account')).toContainText(owner.name);
	});

	test('a new group has an empty state', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const page = await as(owner);
		await openActivity(page, group);
		await expect(page.getByText('No activity yet')).toBeVisible();
	});

	test('loads more as it is scrolled', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		for (let i = 1; i <= 30; i++) {
			await createExpense(owner, group, { title: `Item ${i}`, paidBy: me, paidFor: [me] });
		}
		const page = await as(owner);
		await openActivity(page, group);

		const rows = page.getByTestId('activity-list').locator('li');
		await expect(rows.first()).toContainText('Item 30');
		await expect(rows).toHaveCount(25);
		await page.mouse.wheel(0, 100_000);
		await expect(rows).toHaveCount(30);
		await expect(rows.last()).toContainText('Item 1');
	});

	test('reaches entries older than the newest 100 by scrolling, newest first, once each', async ({
		as
	}) => {
		test.setTimeout(180_000);
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		for (let i = 1; i <= 250; i++) {
			await createExpense(owner, group, { title: `Item ${i}`, paidBy: me, paidFor: [me] });
		}
		const page = await as(owner);
		await openActivity(page, group);

		const rows = page.getByTestId('activity-list').locator('li');
		await expect(rows.first()).toContainText('Item 250');
		await expect
			.poll(
				async () => {
					await page.mouse.wheel(0, 100_000);
					return rows.count();
				},
				{ timeout: 60_000 }
			)
			.toBe(250);
		await expect(rows.last()).toContainText('Item 1');

		const titles = await rows.evaluateAll((items) =>
			items.map((item) => /Item (\d+)/.exec(item.textContent ?? '')?.[1])
		);
		expect(titles).toEqual(Array.from({ length: 250 }, (_, i) => String(250 - i)));
		await expect(page.getByTestId('activity-more')).toHaveCount(0);
	});

	test('fits a 360px phone', async ({ as }) => {
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		await createExpense(owner, group, {
			title: 'A very long title that has to wrap somewhere on a small screen without overflowing',
			paidBy: me,
			paidFor: [me]
		});
		const page = await as(owner);
		await page.setViewportSize({ width: 360, height: 740 });
		await openActivity(page, group);
		await expect(entry(page, 'created the expense')).toBeVisible();
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);
	});
});
