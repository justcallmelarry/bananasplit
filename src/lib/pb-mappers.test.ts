import { describe, expect, it } from 'vitest';
import { expenseRowToStats } from './pb-mappers.js';
import type { StatsCategory } from './totals.js';

const groceries: StatsCategory = {
	key: 'food-and-drink.groceries',
	grouping: 'Food and Drink',
	name: 'Groceries'
};

const row = {
	id: 'e1',
	title: 'Weekly shop',
	expense_date: '2026-03-04',
	is_reimbursement: false,
	category: 'cat1',
	amount: 1000,
	paid_by: 'alice',
	paid_for: [
		{ participant: 'alice', amount: 500 },
		{ participant: 'bob', amount: 500 }
	]
};

describe('expenseRowToStats', () => {
	it('maps a mirror row and resolves its category', () => {
		expect(expenseRowToStats(row, new Map([['cat1', groceries]]))).toEqual({
			id: 'e1',
			title: 'Weekly shop',
			expenseDate: '2026-03-04',
			isReimbursement: false,
			category: groceries,
			amount: 1000,
			paidBy: 'alice',
			owed: [
				{ participantId: 'alice', amount: 500 },
				{ participantId: 'bob', amount: 500 }
			]
		});
	});

	it('gives no category when the id is empty or unknown', () => {
		const categories = new Map([['cat1', groceries]]);

		expect(expenseRowToStats({ ...row, category: '' }, categories).category).toBeNull();
		expect(expenseRowToStats({ ...row, category: 'gone' }, categories).category).toBeNull();
	});
});
