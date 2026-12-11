import { createGroup, createUser, serverExpenses } from '../api.js';
import { addExpense, openGroup, pendingMarks } from './actions.js';
import { expect, test } from './fixtures.js';

test.describe('a connection that comes and goes during replay', () => {
	test('lost requests and lost answers end in every change on the server exactly once', async ({
		device
	}) => {
		test.setTimeout(150_000);
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();
		await phone.goOffline();

		const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
		for (const [index, title] of titles.entries()) {
			await addExpense(phone.page, group, { title, amount: `${index + 1}.00` });
		}
		await expect(pendingMarks(phone.page)).toHaveCount(titles.length);

		let writes = 0;
		await phone.context.route('**/api/bananasplit/groups/*/expenses', async (route) => {
			if (route.request().method() !== 'POST') return route.continue();
			writes++;
			if (writes % 3 === 1) {
				await route.fetch();
				return route.abort('connectionreset');
			}
			if (writes % 3 === 2) return route.abort('connectionreset');
			return route.continue();
		});
		await phone.goOnline();

		await expect(phone.page.getByTestId('connectivity-status')).toHaveAttribute(
			'data-mode',
			'idle',
			{ timeout: 120_000 }
		);
		await expect(pendingMarks(phone.page)).toHaveCount(0);
		expect(writes).toBeGreaterThan(titles.length);

		const server = await serverExpenses(owner, group.id);
		expect(server.map((e) => e.title).sort()).toEqual([...titles].sort());
		expect(new Set(server.map((e) => e.id)).size).toBe(titles.length);
	});
});
