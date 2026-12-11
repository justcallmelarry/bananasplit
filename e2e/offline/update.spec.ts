import { createGroup, createUser, serverExpenses } from '../api.js';
import { addExpense, expenseLink, openGroup, pendingMarks } from './actions.js';
import { canDeploy, deployNewShell, NEW_VERSION, SHELL_MARKER } from './deploy.js';
import { expect, test } from './fixtures.js';

test.skip(!canDeploy(), 'needs the compose stack of npm run e2e to swap the served build');

test.describe('an app update while installed', () => {
	test('prompts, switches on reload, and keeps the mirror and the outbox', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		const marker = phone.page.locator(`meta[name="${SHELL_MARKER}"]`);
		await expect(marker).toHaveCount(0);

		let blockWrites = true;
		await phone.context.route('**/api/bananasplit/groups/*/expenses', (route) =>
			route.request().method() === 'POST' && blockWrites
				? route.abort('connectionreset')
				: route.continue()
		);
		await addExpense(phone.page, group, { title: 'Waiting', amount: '7.00' });
		await expect(pendingMarks(phone.page)).toHaveCount(1);

		const restore = deployNewShell();
		try {
			await phone.page.evaluate(async () => {
				const registration = await navigator.serviceWorker.getRegistration();
				await registration?.update();
			});
			const toast = phone.page.getByText('New version available');
			await expect(toast).toBeVisible();
			await expect(marker).toHaveCount(0);

			await phone.page.getByRole('button', { name: 'Reload' }).click();
			await expect(marker).toHaveCount(1);
			await expect
				.poll(() => phone.page.evaluate(() => caches.keys()))
				.toEqual([`shell-${NEW_VERSION}`]);

			await expect(expenseLink(phone.page, 'Waiting')).toBeVisible();
			await expect(pendingMarks(phone.page)).toHaveCount(1);

			blockWrites = false;
			await expect
				.poll(async () => (await serverExpenses(owner, group.id)).map((e) => e.title))
				.toEqual(['Waiting']);
		} finally {
			restore();
		}
	});
});
