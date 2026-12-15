import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { addGuest, createExpense, createGroup, tinyPng } from './fixtures.js';
import { adminClient, createUser } from './harness.js';

async function status(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
		return 200;
	} catch (err) {
		if (err instanceof ClientResponseError) return err.status;
		throw err;
	}
}

async function setup() {
	const alice = await createUser();
	const bob = await createUser();
	const mallory = await createUser();
	const { group, participantOf } = await createGroup(alice, [bob]);
	const pa = participantOf[alice.user.id];
	const pb = participantOf[bob.user.id];
	const { expense, rows } = await createExpense(group, pa, [
		{ participant: pa, amount: 500 },
		{ participant: pb, amount: 500 }
	]);
	const admin = await adminClient();
	const series = await admin.collection('recurring_series').create({
		group: group.id,
		rule: 'MONTHLY',
		anchor_day: 1,
		next_date: '2026-10-01',
		status: 'active',
		last_expense: expense.id,
		occurrences: 1,
		rev: 1
	});
	const activity = await admin.collection('activities').create({
		group: group.id,
		user: alice.user.id,
		activity_type: 'CREATE_EXPENSE',
		expense: expense.id
	});
	return { alice, bob, mallory, group, pa, pb, expense, rows, series, activity };
}

describe('expense collections: reads', () => {
	it('lets members read and hides everything from non-members', async () => {
		const s = await setup();
		const reads: [string, string][] = [
			['expenses', s.expense.id],
			['expense_paid_for', s.rows[0].id],
			['recurring_series', s.series.id],
			['activities', s.activity.id]
		];
		for (const [collection, id] of reads) {
			for (const member of [s.alice, s.bob]) {
				expect((await member.pb.collection(collection).getOne(id)).id, collection).toBe(id);
			}
			expect(await s.mallory.pb.collection(collection).getFullList(), collection).toEqual([]);
			expect(await status(s.mallory.pb.collection(collection).getOne(id)), collection).toBe(404);
		}
		const rows = await s.bob.pb.collection('expense_paid_for').getFullList();
		expect(rows.map((r) => r.amount).sort()).toEqual([500, 500]);
	});
});

describe('expense collections: no direct client writes', () => {
	it('rejects create, update and delete on expenses, paid_for, series and activities', async () => {
		const s = await setup();
		const targets: [string, string, Record<string, unknown>][] = [
			['expenses', s.expense.id, { group: s.group.id, title: 'x', amount: 1, paid_by: s.pa.id }],
			[
				'expense_paid_for',
				s.rows[0].id,
				{ expense: s.expense.id, participant: s.pa.id, shares: 1 }
			],
			['recurring_series', s.series.id, { group: s.group.id, rule: 'DAILY', status: 'active' }],
			['activities', s.activity.id, { group: s.group.id, activity_type: 'UPDATE_GROUP' }]
		];
		for (const [collection, id, body] of targets) {
			const c = s.alice.pb.collection(collection);
			expect(await status(c.create(body)), `${collection} create`).toBe(403);
			expect(await status(c.update(id, { notes: 'x' })), `${collection} update`).toBe(403);
			expect(await status(c.delete(id)), `${collection} delete`).toBe(403);
		}
	});
});

describe('expense collections: integrity', () => {
	it('cascades group -> expenses -> paid_for', async () => {
		const s = await setup();
		const admin = await adminClient();
		await admin.collection('groups').delete(s.group.id);
		const left = async (collection: string, filter: string) =>
			(await admin.collection(collection).getList(1, 1, { filter })).totalItems;
		const byGroup = admin.filter('group = {:g}', { g: s.group.id });
		for (const collection of ['expenses', 'recurring_series', 'activities']) {
			expect(await left(collection, byGroup), collection).toBe(0);
		}
		const byExpense = admin.filter('expense = {:e}', { e: s.expense.id });
		expect(await left('expense_paid_for', byExpense)).toBe(0);
		expect(
			(await admin.collection('participants').getList(1, 1, { filter: byGroup })).totalItems
		).toBe(0);
	});

	it('clears recurring_series.last_expense when the expense is deleted', async () => {
		const s = await setup();
		const admin = await adminClient();
		await admin.collection('expenses').delete(s.expense.id);
		const series = await admin.collection('recurring_series').getOne(s.series.id);
		expect(series.last_expense).toBe('');
		expect(await status(admin.collection('expense_paid_for').getOne(s.rows[0].id))).toBe(404);
	});

	it('allows one paid-for row per participant with at least one share', async () => {
		const s = await setup();
		const admin = await adminClient();
		const rows = admin.collection('expense_paid_for');
		expect(
			await status(
				rows.create({ expense: s.expense.id, participant: s.pa.id, shares: 100, amount: 0 })
			)
		).toBe(400);
		const guest = await addGuest(s.group, 'Guest');
		expect(
			await status(
				rows.create({ expense: s.expense.id, participant: guest.id, shares: 0, amount: 0 })
			)
		).toBe(400);
	});

	it('validates dates and amount bounds', async () => {
		const s = await setup();
		await expect(
			createExpense(s.group, s.pa, [{ participant: s.pa, amount: 100 }], {
				expense_date: '2026-9-1'
			})
		).rejects.toThrow();
		await expect(
			createExpense(s.group, s.pa, [{ participant: s.pa, amount: 10_000_000_01 }])
		).rejects.toThrow();
		await expect(
			createExpense(s.group, s.pa, [{ participant: s.pa, amount: -10_000_000_00 }])
		).resolves.toBeTruthy();
	});

	it('keeps (external_source, external_id) unique per group, ignoring empty ids', async () => {
		const s = await setup();
		const key = { external_source: 'bank', external_id: 'tx-1' };
		const one = [{ participant: s.pa, amount: 100 }];
		await createExpense(s.group, s.pa, one, key);
		await expect(createExpense(s.group, s.pa, one, key)).rejects.toThrow();
		await createExpense(s.group, s.pa, one, { ...key, external_source: 'other-bank' });

		const other = await createGroup(s.alice);
		const otherPa = other.participantOf[s.alice.user.id];
		await createExpense(other.group, otherPa, [{ participant: otherPa, amount: 100 }], key);

		await createExpense(s.group, s.pa, one, { external_source: 'bank', external_id: '' });
		await createExpense(s.group, s.pa, one, { external_source: 'bank', external_id: '' });
		await createExpense(s.group, s.pa, one);
	});
});

describe('expense_documents', () => {
	it('lets members upload unattached documents and delete them while unattached', async () => {
		const s = await setup();
		const form = () => {
			const f = new FormData();
			f.append('group', s.group.id);
			f.append('file', tinyPng(), 'receipt.png');
			f.append('width', '1');
			f.append('height', '1');
			return f;
		};

		const doc = await s.bob.pb.collection('expense_documents').create(form());
		expect(doc.expense).toBe('');
		expect(doc.file).toMatch(/\.png$/);
		expect(await status(s.mallory.pb.collection('expense_documents').create(form()))).toBe(400);
		expect(await status(s.mallory.pb.collection('expense_documents').getOne(doc.id))).toBe(404);

		const attached = form();
		attached.append('expense', s.expense.id);
		expect(await status(s.bob.pb.collection('expense_documents').create(attached))).toBe(400);

		const admin = await adminClient();
		const other = await s.bob.pb.collection('expense_documents').create(form());
		await admin.collection('expense_documents').update(other.id, { expense: s.expense.id });
		expect(await status(s.bob.pb.collection('expense_documents').delete(other.id))).toBe(404);
		expect(
			await status(s.bob.pb.collection('expense_documents').update(doc.id, { width: 2 }))
		).toBe(403);
		expect(await status(s.bob.pb.collection('expense_documents').delete(doc.id))).toBe(200);
	});

	it('rejects non-image files', async () => {
		const s = await setup();
		const f = new FormData();
		f.append('group', s.group.id);
		f.append('file', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
		expect(await status(s.alice.pb.collection('expense_documents').create(f))).toBe(400);
	});
});

describe('user_group_prefs', () => {
	it('keep the category help switches per user, on until turned off (bananasplit#155)', async () => {
		const s = await setup();
		const mine = await s.alice.pb.collection('user_group_prefs').create({
			user: s.alice.user.id,
			group: s.group.id
		});
		expect(mine).toMatchObject({ category_suggestions_off: false, frequent_categories_off: false });

		const changed = await s.alice.pb
			.collection('user_group_prefs')
			.update(mine.id, { category_suggestions_off: true });
		expect(changed).toMatchObject({
			category_suggestions_off: true,
			frequent_categories_off: false
		});

		const bobs = await s.bob.pb.collection('user_group_prefs').create({
			user: s.bob.user.id,
			group: s.group.id
		});
		expect(bobs).toMatchObject({ category_suggestions_off: false, frequent_categories_off: false });
	});

	it('are private to the user and limited to their groups', async () => {
		const s = await setup();
		const prefs = await s.alice.pb.collection('user_group_prefs').create({
			user: s.alice.user.id,
			group: s.group.id,
			favorite: true,
			default_splitting: { splitMode: 'BY_SHARES', paidFor: null }
		});
		expect(prefs.default_splitting).toEqual({ splitMode: 'BY_SHARES', paidFor: null });
		expect(await s.bob.pb.collection('user_group_prefs').getFullList()).toEqual([]);
		expect(
			await status(s.bob.pb.collection('user_group_prefs').update(prefs.id, { favorite: false }))
		).toBe(404);

		const updated = await s.alice.pb
			.collection('user_group_prefs')
			.update(prefs.id, { favorite: false });
		expect(updated.favorite).toBe(false);
		expect(
			await status(
				s.alice.pb.collection('user_group_prefs').update(prefs.id, { user: s.bob.user.id })
			)
		).toBe(404);

		expect(
			await status(
				s.bob.pb.collection('user_group_prefs').create({ user: s.alice.user.id, group: s.group.id })
			)
		).toBe(400);
		expect(
			await status(
				s.mallory.pb
					.collection('user_group_prefs')
					.create({ user: s.mallory.user.id, group: s.group.id })
			)
		).toBe(400);
		expect(
			await status(
				s.alice.pb
					.collection('user_group_prefs')
					.create({ user: s.alice.user.id, group: s.group.id })
			)
		).toBe(400);
	});
});
