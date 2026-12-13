import { createGroup, createUser, removeParticipant, serverExpenses } from '../api.js';
import { addExpense, openGroup } from './actions.js';
import { expect, test } from './fixtures.js';

test.describe('a participant removed while a change waited', () => {
	test('says who is gone and lets the change be fixed and sent', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const sam = group.participants.find((p) => p.name === 'Sam')!;
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();

		await phone.goOffline();
		await addExpense(phone.page, group, { title: 'Dinner', amount: '30.00' });
		await removeParticipant(owner, group.id, sam.id);
		await phone.goOnline();

		await expect(phone.page.getByTestId('connectivity-status')).toContainText('1 change');
		await phone.page.getByTestId('connectivity-status').click();
		await expect(phone.page.getByText('Sam is no longer in this group.')).toBeVisible();
		await phone.page.getByTestId('fix-op').click();

		await expect(phone.page.getByTestId('gone-note')).toContainText(
			'Sam is no longer in this group'
		);
		await expect(phone.page.getByRole('checkbox', { name: 'Sam' })).toHaveCount(0);
		await expect(phone.page.getByRole('checkbox', { name: 'Pat' })).toBeChecked();
		await phone.page.getByRole('button', { name: 'Save changes' }).click();

		await expect(phone.page.getByTestId('connectivity-status')).toHaveAttribute(
			'data-mode',
			'idle'
		);
		const [dinner] = (await serverExpenses(owner, group.id)).filter((e) => e.title === 'Dinner');
		expect(dinner.paidFor.map((row) => row.participant).sort()).toEqual(
			group.participants
				.filter((p) => p.name !== 'Sam')
				.map((p) => p.id)
				.sort()
		);
	});

	test('asks for a new payer when the payer is the one who is gone', async ({ device }) => {
		const owner = await createUser();
		const group = await createGroup(owner, { participants: [owner.name, 'Pat', 'Sam'] });
		const sam = group.participants.find((p) => p.name === 'Sam')!;
		const phone = await device(owner);
		await openGroup(phone.page, group);
		await phone.installed();

		await phone.goOffline();
		await addExpense(phone.page, group, { title: 'Taxi', amount: '12.00', paidBy: 'Sam' });
		await removeParticipant(owner, group.id, sam.id);
		await phone.goOnline();

		await phone.page.getByTestId('connectivity-status').click();
		await phone.page.getByTestId('fix-op').click();
		await expect(phone.page.getByTestId('gone-note')).toContainText('Choose who paid');
		await phone.page.getByRole('button', { name: 'Save changes' }).click();
		await expect(phone.page.getByText('Choose who paid.')).toBeVisible();

		await phone.page.getByRole('combobox', { name: 'Paid by' }).click();
		await phone.page.getByRole('option', { name: 'Pat' }).click();
		await phone.page.getByRole('button', { name: 'Save changes' }).click();
		await expect(phone.page.getByTestId('connectivity-status')).toHaveAttribute(
			'data-mode',
			'idle'
		);
		const [taxi] = (await serverExpenses(owner, group.id)).filter((e) => e.title === 'Taxi');
		expect(taxi.paid_by).toBe(group.participants.find((p) => p.name === 'Pat')!.id);
	});
});
