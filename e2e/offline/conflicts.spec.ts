import {
	createExpense,
	createGroup,
	createUser,
	deletedServerExpenses,
	serverDocuments,
	serverExpenses
} from '../api.js';
import { picture } from '../images.js';
import { changeAmount, deleteExpense, editFromList, expenseLink, openGroup } from './actions.js';
import type { Device } from './device.js';
import { expect, test } from './fixtures.js';

async function setUp(device: (user: Awaited<ReturnType<typeof createUser>>) => Promise<Device>) {
	const owner = await createUser();
	const group = await createGroup(owner, { participants: [owner.name, 'Pat'] });
	const [me, pat] = group.participants.map((p) => p.id);
	await createExpense(owner, group, {
		title: 'Pizza',
		amount: 3000,
		paidBy: me,
		paidFor: [me, pat]
	});
	const first = await device(owner);
	const second = await device(owner);
	for (const phone of [first, second]) {
		await openGroup(phone.page, group);
		await expect(expenseLink(phone.page, 'Pizza')).toBeVisible();
		await phone.installed();
	}
	return { owner, group, first, second };
}

async function openResolution(device: Device) {
	await device.page.getByTestId('connectivity-status').click();
	await device.page.getByRole('button', { name: 'Resolve' }).click();
}

const pizza = async (owner: Parameters<typeof serverExpenses>[0], groupId: string) =>
	(await serverExpenses(owner, groupId)).filter((e) => e.title === 'Pizza');

test.describe('conflicts', () => {
	test.describe('both sides edited the same expense', () => {
		async function collide(device: Parameters<typeof setUp>[0]) {
			const setup = await setUp(device);
			await setup.first.goOffline();
			await changeAmount(setup.first.page, setup.group, 'Pizza', '50.00');
			await changeAmount(setup.second.page, setup.group, 'Pizza', '40.00');
			await expect
				.poll(async () => (await pizza(setup.owner, setup.group.id))[0]?.amount)
				.toBe(4000);
			await setup.first.goOnline();
			await expect(setup.first.page.getByTestId('connectivity-status')).toContainText('1 change');
			await openResolution(setup.first);
			await expect(
				setup.first.page.getByRole('dialog', { name: 'Someone changed this expense too' })
			).toBeVisible();
			return setup;
		}

		test('keep mine replaces their version', async ({ device }) => {
			const { owner, group, first } = await collide(device);
			await first.page.getByRole('button', { name: 'Keep mine' }).click();
			await expect.poll(async () => (await pizza(owner, group.id))[0]?.amount).toBe(5000);
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
			expect(await pizza(owner, group.id)).toHaveLength(1);
		});

		test('take theirs drops my change', async ({ device }) => {
			const { owner, group, first } = await collide(device);
			await first.page.getByRole('button', { name: 'Take theirs' }).click();
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
			await expect(first.page.getByRole('link', { name: /Pizza/ })).toContainText('€40.00');
			expect((await pizza(owner, group.id))[0].amount).toBe(4000);
		});

		test("take theirs brings the other side's photos into the list at once", async ({ device }) => {
			const { owner, group, first, second } = await setUp(device);
			await first.goOffline();
			await changeAmount(first.page, group, 'Pizza', '50.00');

			await editFromList(second.page, 'Pizza');
			await second.page.getByTestId('document-picker').setInputFiles(picture('receipt.png'));
			await expect(second.page.getByTestId('documents').getByRole('img')).toHaveCount(1);
			await second.page.getByRole('textbox', { name: 'Amount', exact: true }).fill('40.00');
			await second.page.getByRole('button', { name: 'Save changes' }).click();
			await expect.poll(async () => (await pizza(owner, group.id))[0]?.amount).toBe(4000);
			expect(await serverDocuments(owner, group.id)).toHaveLength(1);

			await first.goOnline();
			await expect(first.page.getByTestId('connectivity-status')).toContainText('1 change');
			await openResolution(first);
			await first.page.getByRole('button', { name: 'Take theirs' }).click();
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
			await expect(first.page.getByLabel('1 document')).toBeVisible();
		});

		test('edit merges by hand and saves on top of theirs', async ({ device }) => {
			const { owner, group, first } = await collide(device);
			await first.page.getByRole('link', { name: 'Edit', exact: true }).click();
			await first.page.getByRole('textbox', { name: 'Amount', exact: true }).fill('45.00');
			await first.page.getByRole('button', { name: 'Save changes' }).click();
			await expect.poll(async () => (await pizza(owner, group.id))[0]?.amount).toBe(4500);
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
		});
	});

	test.describe('the other side deleted the expense I edited', () => {
		async function collide(device: Parameters<typeof setUp>[0]) {
			const setup = await setUp(device);
			await setup.first.goOffline();
			await changeAmount(setup.first.page, setup.group, 'Pizza', '50.00');
			await deleteExpense(setup.second.page, setup.group, 'Pizza');
			await expect.poll(async () => (await pizza(setup.owner, setup.group.id)).length).toBe(0);
			await setup.first.goOnline();
			await expect(setup.first.page.getByTestId('connectivity-status')).toContainText('1 change');
			await openResolution(setup.first);
			await expect(
				setup.first.page.getByRole('dialog', { name: 'Someone deleted this expense' })
			).toBeVisible();
			return setup;
		}

		test('restore adds my version back as a new expense', async ({ device }) => {
			const { owner, group, first } = await collide(device);
			await first.page.getByRole('button', { name: 'Restore as new expense' }).click();
			await expect.poll(async () => (await pizza(owner, group.id))[0]?.amount).toBe(5000);
			expect(await pizza(owner, group.id)).toHaveLength(1);
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
		});

		test('restore with my changes brings the same expense back, edited', async ({ device }) => {
			const { owner, group, first } = await collide(device);
			const [deleted] = await deletedServerExpenses(owner, group.id);
			await first.page.getByRole('button', { name: 'Restore with my changes' }).click();
			await expect.poll(async () => (await pizza(owner, group.id))[0]?.amount).toBe(5000);
			expect((await pizza(owner, group.id)).map((e) => e.id)).toEqual([deleted.id]);
			expect(await deletedServerExpenses(owner, group.id)).toHaveLength(0);
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
		});

		test('discard lets the deletion stand', async ({ device }) => {
			const { owner, group, first } = await collide(device);
			await first.page.getByRole('button', { name: 'Discard my change' }).click();
			await expect(first.page.getByTestId('connectivity-status')).toHaveAttribute(
				'data-mode',
				'idle'
			);
			await expect(expenseLink(first.page, 'Pizza')).toHaveCount(0);
			expect(await pizza(owner, group.id)).toHaveLength(0);
		});
	});
});
