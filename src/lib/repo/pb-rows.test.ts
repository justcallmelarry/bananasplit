import type { RecordModel } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { expenseRowToLedger } from '../pb-mappers.js';
import { expenseRow, groupRow, prefsRow } from './pb-rows.js';

const record = (fields: Record<string, unknown>) =>
	({ collectionId: 'x', collectionName: 'y', ...fields }) as RecordModel;

describe('pb-rows', () => {
	it('keeps the stored fields of an expense and embeds the paid-for rows', () => {
		const row = expenseRow(
			record({
				id: 'e1',
				group: 'g1',
				expense_date: '2026-03-01',
				title: 'Dinner',
				category: '',
				amount: 1000,
				paid_by: 'alice',
				is_reimbursement: false,
				split_mode: 'EVENLY',
				recurrence_rule: 'NONE',
				created: 'c',
				updated: 'u',
				expand: {
					expense_paid_for_via_expense: [
						{ id: 'r1', expense: 'e1', participant: 'alice', shares: 100, amount: 500 },
						{ id: 'r2', expense: 'e1', participant: 'bob', shares: 100, amount: 500 }
					]
				}
			})
		);

		expect(row).not.toHaveProperty('expand');
		expect(row).not.toHaveProperty('collectionId');
		expect(row.paid_for).toEqual([
			{ participant: 'alice', shares: 100, amount: 500 },
			{ participant: 'bob', shares: 100, amount: 500 }
		]);
		expect(row.original_amount).toBe(0);
		expect(expenseRowToLedger(row)).toEqual({
			id: 'e1',
			amount: 1000,
			paidBy: 'alice',
			owed: [
				{ participantId: 'alice', amount: 500 },
				{ participantId: 'bob', amount: 500 }
			]
		});
	});

	it('fills optional fields PocketBase leaves empty', () => {
		const row = groupRow(
			record({ id: 'g1', name: 'Trip', currency: '$', owner: 'u1', created: 'c', updated: 'u' })
		);
		expect(row).toMatchObject({
			members: [],
			information: '',
			delete_at: '',
			archived_at: '',
			hidden_categories: [],
			pairwise_debts: false,
			rev: 0
		});
	});

	it('reads the category help switches as off only when they are true (bananasplit#155)', () => {
		const base = { id: 'p1', user: 'u1', group: 'g1', created: 'c', updated: 'u' };
		expect(prefsRow(record(base))).toMatchObject({
			category_suggestions_off: false,
			frequent_categories_off: false
		});
		expect(
			prefsRow(record({ ...base, category_suggestions_off: true, frequent_categories_off: true }))
		).toMatchObject({ category_suggestions_off: true, frequent_categories_off: true });
	});

	it('keeps default splitting only when it is an object', () => {
		const base = { id: 'p1', user: 'u1', group: 'g1', created: 'c', updated: 'u' };
		expect(prefsRow(record({ ...base, default_splitting: '' })).default_splitting).toBeNull();
		expect(
			prefsRow(record({ ...base, default_splitting: { splitMode: 'EVENLY', paidFor: null } }))
				.default_splitting
		).toEqual({ splitMode: 'EVENLY', paidFor: null });
	});
});
