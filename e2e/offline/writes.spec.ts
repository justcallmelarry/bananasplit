import { createExpense, createGroup, createUser, serverExpenses, type TestGroup } from '../api.js';
import type { ServerExpense } from '../api.js';
import {
	addExpense,
	changeAmount,
	deleteExpense,
	expenseLink,
	openGroup,
	pendingMarks
} from './actions.js';
import { expect, test } from './fixtures.js';

const net = (expenses: ServerExpense[], participant: string) =>
	expenses.reduce(
		(sum, expense) =>
			sum +
			(expense.paid_by === participant ? expense.amount : 0) -
			(expense.paidFor.find((row) => row.participant === participant)?.amount ?? 0),
		0
	);

const signed = (cents: number) => `${cents < 0 ? '-' : '+'}€${(Math.abs(cents) / 100).toFixed(2)}`;

const withoutUnsyncedNote = (text: string) =>
	text.replace(/^Includes \d+ unsynced changes?\..*$/m, '').replace(/\n{2,}/g, '\n');

test.describe('writing offline', () => {
	test('create in every split mode, edit and delete offline; one clean sync on reconnect', async ({
		device
	}) => {
		const owner = await createUser();
		const group: TestGroup = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const id = (name: string) => group.participants.find((p) => p.name === name)!.id;
		const me = id(owner.name);
		await createExpense(owner, group, {
			title: 'Pizza',
			amount: 3000,
			paidBy: me,
			paidFor: [me, id('Pat'), id('Sam')]
		});
		await createExpense(owner, group, {
			title: 'Old cinema',
			amount: 2000,
			paidBy: id('Pat'),
			paidFor: [me, id('Pat')]
		});

		const phone = await device(owner);
		const page = () => phone.page;
		await openGroup(page(), group);
		await expect(expenseLink(page(), 'Pizza')).toBeVisible();
		await phone.installed();
		await phone.goOffline();

		await addExpense(page(), group, {
			title: 'Taxi',
			amount: '30.00',
			split: { mode: 'EVENLY', among: [owner.name, 'Pat'] }
		});
		await addExpense(page(), group, {
			title: 'Rent',
			amount: '100.00',
			paidBy: 'Pat',
			split: {
				mode: 'BY_SHARES',
				values: { [owner.name]: '1', Pat: '1', Sam: '2' }
			}
		});
		await addExpense(page(), group, {
			title: 'Tickets',
			amount: '60.00',
			paidBy: 'Sam',
			split: {
				mode: 'BY_PERCENTAGE',
				values: { [owner.name]: '50', Pat: '30', Sam: '20' }
			}
		});
		await addExpense(page(), group, {
			title: 'Dinner',
			amount: '45.00',
			split: {
				mode: 'BY_AMOUNT',
				values: { [owner.name]: '10.00', Pat: '15.00', Sam: '20.00' }
			}
		});
		await addExpense(page(), group, {
			title: 'Settle',
			amount: '10.00',
			paidBy: 'Sam',
			reimbursement: true,
			split: { mode: 'EVENLY', among: [owner.name] }
		});
		await changeAmount(page(), group, 'Pizza', '36.00');
		await deleteExpense(page(), group, 'Old cinema');

		// Six rows in the list, and the deleted one under Deleted (bananasplit#177).
		await expect(pendingMarks(page())).toHaveCount(6);
		await page().getByTestId('view-deleted').click();
		await expect(page().getByTestId('deleted-expense').getByTestId('pending-mark')).toHaveCount(1);
		await page().getByTestId('view-all').click();
		await page().goto(`/groups/${group.id}/balances`);
		await expect(page().locator('main')).toContainText('Settle up');
		const balancesOffline = await page().locator('main').innerText();
		expect(balancesOffline).not.toContain('Old cinema');
		await expect(page().getByTestId('unsynced-note')).toContainText(
			/Includes \d+ unsynced changes\. They are not on the server yet\./
		);
		await page().goto(`/groups/${group.id}/stats`);
		await expect(page().getByTestId('unsynced-note')).toContainText(
			/Includes \d+ unsynced changes\. They are not on the server yet\./
		);

		await phone.restart(`/groups/${group.id}/expenses`);
		await expect(pendingMarks(page())).toHaveCount(6);
		await page().getByTestId('view-deleted').click();
		await expect(page().getByTestId('deleted-expense').getByTestId('pending-mark')).toHaveCount(1);
		await page().getByTestId('view-all').click();
		await expect(expenseLink(page(), 'Rent')).toBeVisible();
		await expect(expenseLink(page(), 'Old cinema')).toHaveCount(0);
		expect(await serverExpenses(owner, group.id)).toHaveLength(2);

		await phone.goOnline();
		await expect(pendingMarks(page())).toHaveCount(0);
		await expect(phone.page.getByTestId('connectivity-status')).toHaveAttribute(
			'data-mode',
			'idle'
		);

		const server = await serverExpenses(owner, group.id);
		expect(server.map((e) => e.title).sort()).toEqual([
			'Dinner',
			'Pizza',
			'Rent',
			'Settle',
			'Taxi',
			'Tickets'
		]);
		expect(server.find((e) => e.title === 'Pizza')!.amount).toBe(3600);
		const owed = (title: string) =>
			Object.fromEntries(
				server.find((e) => e.title === title)!.paidFor.map((r) => [r.participant, r.amount])
			);
		expect(owed('Taxi')).toEqual({ [me]: 1500, [id('Pat')]: 1500 });
		expect(owed('Rent')).toEqual({ [me]: 2500, [id('Pat')]: 2500, [id('Sam')]: 5000 });
		expect(owed('Tickets')).toEqual({ [me]: 3000, [id('Pat')]: 1800, [id('Sam')]: 1200 });
		expect(owed('Dinner')).toEqual({ [me]: 1000, [id('Pat')]: 1500, [id('Sam')]: 2000 });
		expect(server.find((e) => e.title === 'Settle')!.is_reimbursement).toBe(true);

		await page().goto(`/groups/${group.id}/stats`);
		await expect(page().getByRole('heading', { level: 1 })).toBeVisible();
		await expect(page().getByTestId('unsynced-note')).toHaveCount(0);

		await page().goto(`/groups/${group.id}/balances`);
		await expect(page().locator('main')).toContainText('Settle up');
		await expect(page().getByTestId('unsynced-note')).toHaveCount(0);
		expect(withoutUnsyncedNote(await page().locator('main').innerText())).toBe(
			withoutUnsyncedNote(balancesOffline)
		);
		for (const participant of [id('Pat'), id('Sam'), me]) {
			await expect(page().locator('main')).toContainText(signed(net(server, participant)));
		}
	});
});
