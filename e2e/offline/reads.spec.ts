import { createExpense, createGroup, createUser } from '../api.js';
import { expect, test } from './fixtures.js';
import { expenseLink, openGroup } from './actions.js';

// What each page must show before its text is taken as the online reference. Pages that are still
// placeholders (activity) are compared as they are and gain an anchor when they ship.
const SECTIONS: Record<string, string | null> = {
	expenses: 'Campsite',
	balances: 'Settle up',
	stats: 'Largest expense',
	activity: null,
	information: 'Bring the tent',
	recurring: 'Firewood'
};

const withoutOfflineNote = (text: string) => text.replace(/^You're offline\..*\n\n?/m, '');

test.describe('reading offline', () => {
	test('every group page shows what it showed online', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, {
			information: 'Bring the tent. Bank: FI00 1234',
			participants: [owner.name, 'Pat', 'Sam']
		});
		const [me, pat, sam] = [owner.name, 'Pat', 'Sam'].map(
			(name) => group.participants.find((p) => p.name === name)!.id
		);
		await createExpense(owner, group, {
			title: 'Campsite',
			amount: 9000,
			paidBy: me,
			paidFor: [me, pat, sam],
			expenseDate: '2026-02-03'
		});
		await createExpense(owner, group, {
			title: 'Groceries',
			amount: 4550,
			paidBy: pat,
			paidFor: [me, pat],
			expenseDate: '2026-02-04',
			notes: 'Mostly pasta'
		});
		await createExpense(owner, group, {
			title: 'Firewood',
			amount: 1200,
			paidBy: sam,
			paidFor: [me, sam],
			expenseDate: '2026-02-05',
			recurrence: { rule: 'MONTHLY' }
		});

		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();

		const online: Record<string, string> = {};
		for (const [section, anchor] of Object.entries(SECTIONS)) {
			await phone.page.goto(`/groups/${group.id}/${section}`);
			await expect(phone.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
			if (anchor) await expect(phone.page.locator('main')).toContainText(anchor);
			online[section] = await phone.page.locator('main').innerText();
		}

		await phone.goOffline();
		await phone.restart(`/groups/${group.id}/expenses`);

		for (const section of Object.keys(SECTIONS)) {
			await phone.page.goto(`/groups/${group.id}/${section}`);
			await expect
				.poll(async () => withoutOfflineNote(await phone.page.locator('main').innerText()))
				.toBe(online[section]);
		}
	});

	test('search finds the same expenses offline', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
		const [me, pat] = group.participants.map((p) => p.id);
		await createExpense(owner, group, { title: 'Campsite', paidBy: me, paidFor: [me, pat] });
		await createExpense(owner, group, { title: 'Camping stove', paidBy: pat, paidFor: [me, pat] });
		await createExpense(owner, group, { title: 'Groceries', paidBy: me, paidFor: [me, pat] });

		const phone = await device(owner);
		await openGroup(phone.page, group);
		await expect(expenseLink(phone.page, 'Groceries')).toBeVisible();
		await phone.installed();
		await phone.goOffline();
		await phone.restart(`/groups/${group.id}/expenses`);

		await phone.page.getByRole('searchbox', { name: /search/i }).fill('camp');
		await expect(expenseLink(phone.page, 'Campsite')).toBeVisible();
		await expect(expenseLink(phone.page, 'Camping stove')).toBeVisible();
		await expect(expenseLink(phone.page, 'Groceries')).toHaveCount(0);
	});
});
