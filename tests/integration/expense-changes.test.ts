/// <reference types="node" />
import type { RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createGroup, tinyPng, type TestUser } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

/** What an expense edit changed, on its activity (bananasplit#174). */

async function setup() {
	const owner = await createUser(undefined, { name: 'Olive' });
	const { group, participantOf } = await createGroup(owner, [], { name: 'Trip' });
	const olive = participantOf[owner.user.id];
	const gus = await addGuest(group, 'Gus');
	const mia = await addGuest(group, 'Mia');
	const url = `/api/bananasplit/groups/${group.id}/expenses`;
	const body = (overrides: Record<string, unknown> = {}) => ({
		expenseDate: '2026-02-03',
		title: 'Dinner',
		amount: 3000,
		paidBy: olive.id,
		paidFor: [olive, gus, mia].map((p) => ({ participant: p.id, shares: 100 })),
		splitMode: 'EVENLY',
		notes: '',
		...overrides
	});
	const created = await owner.pb.send<RecordModel>(url, { method: 'POST', body: body() });
	const edit = async (overrides: Record<string, unknown>) => {
		await owner.pb.send(`${url}/${created.id}`, { method: 'PUT', body: body(overrides) });
		const admin = await adminClient();
		const page = await admin.collection('activities').getList(1, 1, {
			filter: admin.filter('expense = {:e} && activity_type = "UPDATE_EXPENSE"', {
				e: created.id
			}),
			sort: '-time,-id'
		});
		return page.items[0];
	};
	return { owner, group, olive, gus, mia, created, edit };
}

describe('an expense edit records what it changed', () => {
	it('fields with old and new values, people and categories with their names', async () => {
		const s = await setup();
		const row = await s.edit({
			title: 'Dinner out',
			expenseDate: '2026-02-04',
			paidBy: s.gus.id,
			category: 'food-and-drink.dining-out',
			recurrence: { rule: 'MONTHLY' }
		});
		expect(row.changes).toEqual([
			{ field: 'title', from: 'Dinner', to: 'Dinner out' },
			{ field: 'expenseDate', from: '2026-02-03', to: '2026-02-04' },
			{
				field: 'category',
				from: expect.objectContaining({ key: expect.any(String) }),
				to: expect.objectContaining({ key: 'food-and-drink.dining-out' })
			},
			{
				field: 'paidBy',
				from: { id: s.olive.id, name: 'Olive' },
				to: { id: s.gus.id, name: 'Gus' }
			},
			{ field: 'recurrence', from: 'NONE', to: 'MONTHLY' }
		]);
	});

	it('notes only as changed, never their text', async () => {
		const s = await setup();
		await s.edit({ notes: 'door code 4711' });
		const row = await s.edit({ notes: '' });
		expect(row.changes).toEqual([{ field: 'notes' }]);
		const admin = await adminClient();
		const all = await admin.collection('activities').getFullList({
			filter: admin.filter('group = {:g}', { g: s.group.id })
		});
		expect(JSON.stringify(all)).not.toContain('4711');
	});

	it('a new total with the same split is just the amount', async () => {
		const s = await setup();
		const row = await s.edit({ amount: 4500 });
		expect(row.changes).toEqual([{ field: 'amount', from: 3000, to: 4500 }]);
	});

	it('the split per person: who was added or removed and whose share changed', async () => {
		const s = await setup();
		const row = await s.edit({
			splitMode: 'BY_SHARES',
			paidFor: [
				{ participant: s.olive.id, shares: 200 },
				{ participant: s.gus.id, shares: 100 }
			]
		});
		expect(row.changes).toEqual([
			{ field: 'splitMode', from: 'EVENLY', to: 'BY_SHARES' },
			{
				field: 'paidFor',
				added: [],
				removed: [{ id: s.mia.id, name: 'Mia', amount: 1000 }],
				changed: [{ id: s.olive.id, name: 'Olive', from: 1000, to: 2000 }]
			}
		]);
	});

	it('another currency and documents', async () => {
		const s = await setup();
		const doc = await uploadDocument(s.owner, s.group.id);
		const row = await s.edit({
			originalAmount: 3300,
			originalCurrency: 'USD',
			conversionRate: 0.9091,
			documents: [doc.id]
		});
		expect(row.changes).toEqual([
			{ field: 'original', from: null, to: { amount: 3300, currency: 'USD' } },
			{ field: 'conversionRate', from: null, to: 0.9091 },
			{ field: 'documents', added: 1, removed: 0 }
		]);
		const removed = await s.edit({ documents: [] });
		expect(removed.changes).toEqual([
			{ field: 'original', from: { amount: 3300, currency: 'USD' }, to: null },
			{ field: 'conversionRate', from: 0.9091, to: null },
			{ field: 'documents', added: 0, removed: 1 }
		]);
	});

	it('a save that changes nothing records an empty list, and creates record none', async () => {
		const s = await setup();
		const row = await s.edit({});
		expect(row.changes).toEqual([]);
		const admin = await adminClient();
		const created = await admin
			.collection('activities')
			.getFirstListItem(
				admin.filter('expense = {:e} && activity_type = "CREATE_EXPENSE"', { e: s.created.id })
			);
		expect(created.changes ?? null).toBeNull();
	});
});

async function uploadDocument(user: TestUser, groupId: string): Promise<RecordModel> {
	const form = new FormData();
	form.append('group', groupId);
	form.append('file', tinyPng(), 'receipt.png');
	return user.pb.collection('expense_documents').create(form);
}
