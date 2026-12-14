import { createExpense, createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { openGroup } from './actions.js';

test.describe('older activity entries', () => {
	test('offline, the end of the mirrored 100 says older entries need a connection, then loads them', async ({
		device
	}) => {
		test.setTimeout(180_000);
		const owner = await createUser();
		const group = await createGroup(owner);
		const me = group.participants.find((p) => p.user)!.id;
		for (let i = 1; i <= 130; i++) {
			await createExpense(owner, group, { title: `Item ${i}`, paidBy: me, paidFor: [me] });
		}
		const phone = await device(owner);
		const page = phone.page;
		await openGroup(page, group);
		await phone.installed();
		await page.getByRole('link', { name: 'Activity' }).click();
		const rows = page.getByTestId('activity-list').locator('li');
		await expect(rows.first()).toContainText('Item 130');

		await phone.goOffline();
		const errors: Error[] = [];
		page.on('pageerror', (error) => errors.push(error));
		// The page reveals 25 rows at a time as the end comes near, so keep scrolling until the end of
		// the mirrored 100 is reached: stopping when the 100th row renders can leave the end below the
		// screen, and then nothing asks for older entries.
		const unavailable = page.getByTestId('activity-older-unavailable');
		await expect
			.poll(async () => {
				await page.mouse.wheel(0, 100_000);
				return unavailable.count();
			})
			.toBe(1);
		await expect(rows).toHaveCount(100);
		await expect(unavailable).toContainText('Older entries need a connection');
		await expect(unavailable).toHaveAttribute('data-status', 'offline');
		await expect(rows.last()).toContainText('Item 31');
		expect(errors).toEqual([]);

		await phone.goOnline();
		await expect
			.poll(async () => {
				await page.mouse.wheel(0, 100_000);
				return rows.count();
			})
			.toBe(130);
		await expect(rows.last()).toContainText('Item 1');
		await expect(unavailable).toHaveCount(0);
	});
});
