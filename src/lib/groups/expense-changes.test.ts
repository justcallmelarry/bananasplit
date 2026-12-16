import { describe, expect, it } from 'vitest';
import { getCurrency } from '../currency.js';
import type { DateFormat } from '../format.js';
import { changeLines, withLiveNames, type ExpenseChange } from './expense-changes.js';

const ctx = {
	currency: getCurrency('EUR', 'en-US'),
	dateFormat: { formatLocale: 'en-US', dateShort: '', dateLong: '' } satisfies DateFormat,
	money: { formatLocale: 'en-US' }
};

describe('changeLines', () => {
	it('words every field in the reader language, dates and currency', () => {
		const changes: ExpenseChange[] = [
			{ field: 'title', from: 'Dinner', to: 'Dinner out' },
			{ field: 'expenseDate', from: '2026-02-03', to: '2026-02-04' },
			{ field: 'amount', from: 3000, to: 4500 },
			{ field: 'original', from: null, to: { amount: 3300, currency: 'USD' } },
			{ field: 'conversionRate', from: null, to: 0.909091 },
			{
				field: 'category',
				from: null,
				to: { key: 'food-and-drink.dining-out', name: 'Dining Out' }
			},
			{ field: 'paidBy', from: { id: 'p1', name: 'Olive' }, to: { id: 'p2', name: 'Gus' } },
			{ field: 'isReimbursement', from: false, to: true },
			{ field: 'splitMode', from: 'EVENLY', to: 'BY_SHARES' },
			{
				field: 'paidFor',
				added: [{ id: 'p3', name: 'Mia', amount: 500 }],
				removed: [{ id: 'p4', name: '', amount: 1000 }],
				changed: [{ id: 'p1', name: 'Olive', from: 1000, to: 2000 }]
			},
			{ field: 'recurrence', from: 'NONE', to: 'MONTHLY' },
			{ field: 'notes' },
			{ field: 'documents', added: 2, removed: 1 }
		];
		expect(changeLines(changes, ctx)).toEqual([
			'Title: Dinner → Dinner out',
			expect.stringMatching(/^Date: .*3.* → .*4/),
			'Amount: €30.00 → €45.00',
			'Original amount: none → $33.00',
			'Exchange rate: none → 0.909091',
			expect.stringMatching(/^Category: none → \S/),
			'Paid by: Olive → Gus',
			'Marked as a reimbursement',
			'Split: Evenly → By shares',
			'Mia added to the split (€5.00)',
			'Someone removed from the split',
			'Olive owes: €10.00 → €20.00',
			'Repeats: Never → Monthly',
			'Notes changed',
			'2 documents added',
			'1 document removed'
		]);
	});

	it('has nothing to say for an edit that changed nothing', () => {
		expect(changeLines([], ctx)).toEqual([]);
	});
});

describe('withLiveNames', () => {
	it('puts in the current names of people who still exist, and keeps the stored one otherwise', () => {
		const changes: ExpenseChange[] = [
			{ field: 'paidBy', from: { id: 'p1', name: 'Ollie' }, to: { id: 'p9', name: 'Gone' } },
			{
				field: 'paidFor',
				added: [{ id: 'p1', name: 'Ollie', amount: 1 }],
				removed: [],
				changed: []
			},
			{ field: 'title', from: 'a', to: 'b' }
		];
		expect(withLiveNames(changes, new Map([['p1', 'Olive']]))).toEqual([
			{ field: 'paidBy', from: { id: 'p1', name: 'Olive' }, to: { id: 'p9', name: 'Gone' } },
			{
				field: 'paidFor',
				added: [{ id: 'p1', name: 'Olive', amount: 1 }],
				removed: [],
				changed: []
			},
			{ field: 'title', from: 'a', to: 'b' }
		]);
	});
});
