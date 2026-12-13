import { readFile } from 'node:fs/promises';
import { createExpense, createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { goToSettings } from '../pages.js';
import { addExpense, openGroup, pendingMarks } from './actions.js';

test.describe('export without a connection', () => {
	test('writes the file from the copy on the device, including a change still waiting to sync', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const me = group.participants.find((p) => p.user)!.id;
		await createExpense(owner, group, { title: 'Taxi', amount: 1250, paidBy: me, paidFor: [me] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await expect(phone.page.getByRole('link', { name: /Taxi/ })).toBeVisible();
		await phone.installed();
		await openGroup(phone.page, group);

		await phone.goOffline();
		await addExpense(phone.page, group, { title: 'Coffee', amount: '3.40' });
		await expect(pendingMarks(phone.page)).toHaveCount(1);

		await goToSettings(phone.page, group);
		await phone.page.getByTestId('export-menu').click();
		const [download] = await Promise.all([
			phone.page.waitForEvent('download'),
			phone.page.getByRole('menuitem', { name: 'Spreadsheet (CSV)' }).click()
		]);
		const text = await readFile((await download.path())!, 'utf8');
		expect(text).toContain('Coffee');
		expect(text).toContain('3.40');
		expect(text).toContain('Taxi');
		expect(text).toContain('12.50');
	});

	test('the JSON says older activity entries were left out and holds what the device has', async ({
		device
	}) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const me = group.participants.find((p) => p.user)!.id;
		for (let batch = 0; batch < 11; batch++) {
			await Promise.all(
				Array.from({ length: 10 }, (_, i) =>
					createExpense(owner, group, {
						title: `Round ${batch * 10 + i}`,
						amount: 100,
						paidBy: me,
						paidFor: [me]
					})
				)
			);
		}
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await expect(phone.page.getByRole('link', { name: /Round/ }).first()).toBeVisible();
		await phone.installed();
		await openGroup(phone.page, group);
		await phone.goOffline();

		await goToSettings(phone.page, group);
		await phone.page.getByTestId('export-menu').click();
		const [download] = await Promise.all([
			phone.page.waitForEvent('download'),
			phone.page.getByRole('menuitem', { name: 'Data (JSON)' }).click()
		]);
		const json = JSON.parse(await readFile((await download.path())!, 'utf8'));
		expect(json.expenses).toHaveLength(110);
		expect(json.activities).toHaveLength(100);
		await expect(phone.page.getByText(/Older activity entries could not be fetched/)).toBeVisible();
	});
});
