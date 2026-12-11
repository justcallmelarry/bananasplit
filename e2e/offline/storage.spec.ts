import { createExpense, createGroup, createUser } from '../api.js';
import { expenseLink, openGroup } from './actions.js';
import { expect, test } from './fixtures.js';

test.describe('storage', () => {
	test('a browser that evicted the mirror gets a full resync, even offline first', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const [me, pat] = group.participants.map((p) => p.id);
		await createExpense(owner, group, { title: 'Campsite', paidBy: me, paidFor: [me, pat] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await expect(expenseLink(phone.page, 'Campsite')).toBeVisible();
		await phone.installed();
		const databases = () =>
			phone.page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name));
		expect(await databases()).toContain(`bananasplit:${owner.id}`);

		await phone.goOffline();
		await phone.evictStorage();
		await phone.restart('/groups');
		await expect(phone.page.getByRole('link', { name: group.name })).toHaveCount(0);

		await phone.goOnline();
		await expect(phone.page.getByRole('link', { name: group.name })).toBeVisible();
		await phone.page.getByRole('link', { name: group.name }).click();
		await expect(expenseLink(phone.page, 'Campsite')).toBeVisible();
		await expect
			.poll(() =>
				phone.page.evaluate(
					(userId) =>
						new Promise<boolean>((resolve) => {
							const open = indexedDB.open(`bananasplit:${userId}`);
							open.onsuccess = () => {
								const db = open.result;
								const read = db.transaction('meta').objectStore('meta').get('initialized');
								read.onsuccess = () => {
									db.close();
									resolve(read.result?.value === true);
								};
							};
						}),
					owner.id
				)
			)
			.toBe(true);
	});

	test('a full disk does not break the app, and syncing resumes once there is room', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const [me, pat] = group.participants.map((p) => p.id);
		await createExpense(owner, group, { title: 'Campsite', paidBy: me, paidFor: [me, pat] });
		const phone = await device(owner);
		const errors: Error[] = [];
		phone.page.on('pageerror', (error) => errors.push(error));
		await openGroup(phone.page, group);
		await expect(expenseLink(phone.page, 'Campsite')).toBeVisible();

		await phone.page.evaluate(() => {
			const state = window as unknown as { __diskFull: boolean };
			state.__diskFull = true;
			for (const method of ['put', 'add'] as const) {
				const original = IDBObjectStore.prototype[method];
				IDBObjectStore.prototype[method] = function (...args: [unknown, IDBValidKey?]) {
					if (state.__diskFull) throw new DOMException('The disk is full', 'QuotaExceededError');
					return original.apply(this, args);
				};
			}
		});
		await createExpense(owner, group, { title: 'Firewood', paidBy: pat, paidFor: [me, pat] });

		await phone.page.getByTestId('connectivity-status').click();
		await phone.page.getByRole('button', { name: 'Sync now' }).click();
		await expect(phone.page.getByRole('button', { name: 'Sync now' })).toBeEnabled();
		await phone.page.getByRole('button', { name: 'Close' }).click();
		await expect(expenseLink(phone.page, 'Campsite')).toBeVisible();
		await expect(expenseLink(phone.page, 'Firewood')).toHaveCount(0);

		await phone.page.evaluate(() => {
			(window as unknown as { __diskFull: boolean }).__diskFull = false;
		});
		await phone.page.getByTestId('connectivity-status').click();
		await phone.page.getByRole('button', { name: 'Sync now' }).click();
		await phone.page.getByRole('button', { name: 'Close' }).click();
		await expect(expenseLink(phone.page, 'Firewood')).toBeVisible();
		expect(errors).toEqual([]);
	});
});
