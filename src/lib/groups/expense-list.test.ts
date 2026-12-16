import { describe, expect, it } from 'vitest';
import type { ExpenseRow } from '../db/types.js';
import {
	countDocuments,
	expenseBalanceFor,
	expenseNumberLabel,
	searchExpenses,
	summarizePaidFor
} from './expense-list.js';

const people = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name }));

function expense(
	amount: number,
	paidBy: string,
	owed: [string, number][]
): Pick<ExpenseRow, 'id' | 'amount' | 'paid_by' | 'paid_for'> {
	return {
		id: 'e1',
		amount,
		paid_by: paidBy,
		paid_for: owed.map(([participant, owedAmount]) => ({
			participant,
			shares: 100,
			amount: owedAmount
		}))
	};
}

describe('searchExpenses', () => {
	const expenses = [
		{ title: 'Café Münster' },
		{ title: 'Groceries' },
		{ title: 'ÉCLAIRS and tea' },
		{ title: 'Taxi' }
	];

	it('is case and accent insensitive', () => {
		expect(searchExpenses(expenses, 'cafe')).toEqual([expenses[0]]);
		expect(searchExpenses(expenses, 'MUNSTER')).toEqual([expenses[0]]);
		expect(searchExpenses(expenses, 'eclairs')).toEqual([expenses[2]]);
		expect(searchExpenses(expenses, 'café')).toEqual([expenses[0]]);
	});

	it('matches anywhere in the title and ignores surrounding spaces', () => {
		expect(searchExpenses(expenses, '  ocer ')).toEqual([expenses[1]]);
	});

	it('finds an expense by its number, with or without #, besides titles holding the digits', () => {
		const numbered = [
			{ title: 'Groceries', number: 4 },
			{ title: 'Room 41', number: 7 },
			{ title: 'Taxi', number: 41 },
			{ title: 'Pending', number: 0 }
		];
		expect(searchExpenses(numbered, '#41')).toEqual([numbered[2]]);
		expect(searchExpenses(numbered, '41')).toEqual([numbered[1], numbered[2]]);
		expect(searchExpenses(numbered, '#0')).toEqual([]);
		expect(searchExpenses(numbered, '4')).toEqual([numbered[0], numbered[1]]);
	});

	it('keeps everything for an empty or blank query, in order', () => {
		expect(searchExpenses(expenses, '')).toEqual(expenses);
		expect(searchExpenses(expenses, '   ')).toEqual(expenses);
	});

	it('returns nothing when no title matches', () => {
		expect(searchExpenses(expenses, 'zzz')).toEqual([]);
	});
});

describe('summarizePaidFor', () => {
	const trio = people('Alice', 'Bob', 'Carol');
	const quartet = people('Alice', 'Bob', 'Carol', 'Dan');

	it('lists who it was paid for, in the participants order', () => {
		const summary = summarizePaidFor(
			expense(900, 'bob', [
				['carol', 450],
				['alice', 450]
			]),
			trio
		);

		expect(summary).toEqual({ kind: 'paidBy', payer: 'Bob', paidFor: ['Alice', 'Carol'] });
	});

	it('says everyone from four participants up', () => {
		const owed: [string, number][] = quartet.map((p) => [p.id, 100]);

		expect(summarizePaidFor(expense(400, 'alice', owed), quartet).paidFor).toBe('everyone');
	});

	it('keeps the names for fewer than four participants, even when all are included', () => {
		const owed: [string, number][] = trio.map((p) => [p.id, 100]);

		expect(summarizePaidFor(expense(300, 'alice', owed), trio).paidFor).toEqual([
			'Alice',
			'Bob',
			'Carol'
		]);
	});

	it('keeps the names when not everyone is included', () => {
		const owed: [string, number][] = [
			['alice', 100],
			['bob', 100],
			['carol', 100]
		];

		expect(summarizePaidFor(expense(300, 'dan', owed), quartet).paidFor).toEqual([
			'Alice',
			'Bob',
			'Carol'
		]);
	});

	it('calls an income received by', () => {
		expect(summarizePaidFor(expense(-500, 'alice', [['bob', -500]]), trio).kind).toBe('receivedBy');
	});

	it('shows a missing participant as the fallback name', () => {
		const summary = summarizePaidFor(expense(100, 'ghost', [['ghost', 100]]), trio, 'Unknown');

		expect(summary).toEqual({ kind: 'paidBy', payer: 'Unknown', paidFor: ['Unknown'] });
	});
});

describe('expenseBalanceFor', () => {
	const shared = expense(1000, 'alice', [
		['alice', 500],
		['bob', 500]
	]);

	it('is what the participant paid minus what they owe', () => {
		expect(expenseBalanceFor(shared, 'alice')).toEqual({ paid: 1000, paidFor: 500, total: 500 });
		expect(expenseBalanceFor(shared, 'bob')).toEqual({ paid: 0, paidFor: 500, total: -500 });
	});

	it('is null for someone who is not involved', () => {
		expect(expenseBalanceFor(shared, 'carol')).toBeNull();
	});
});

describe('countDocuments', () => {
	it('counts attached documents per expense and ignores unattached ones', () => {
		const counts = countDocuments([
			{ expense: 'a' },
			{ expense: 'a' },
			{ expense: 'b' },
			{ expense: '' }
		]);

		expect(counts.get('a')).toBe(2);
		expect(counts.get('b')).toBe(1);
		expect(counts.has('')).toBe(false);
	});
});

describe('expenseNumberLabel', () => {
	it('is #n, and nothing before the server has numbered the expense', () => {
		expect(expenseNumberLabel(41)).toBe('#41');
		expect(expenseNumberLabel(0)).toBeNull();
		expect(expenseNumberLabel(undefined)).toBeNull();
	});
});
