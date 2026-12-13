import { describe, expect, it } from 'vitest';
import type { HistoryExpense } from './category-suggestion.js';
import { frequentCategories } from './frequent-categories.js';

const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`;
const spent = (category: string, date?: number, reimbursement = false): HistoryExpense => ({
	title: 'x',
	category,
	is_reimbursement: reimbursement,
	expense_date: date === undefined ? undefined : day(date)
});

describe('frequentCategories', () => {
	it('ranks by how often a category was used', () => {
		const history = [
			spent('dining', 1),
			spent('groceries', 2),
			spent('groceries', 3),
			spent('taxi', 4),
			spent('groceries', 5),
			spent('dining', 6)
		];
		expect(frequentCategories(history)).toEqual(['groceries', 'dining', 'taxi']);
	});

	it('is empty below three categorised expenses', () => {
		expect(frequentCategories([])).toEqual([]);
		expect(frequentCategories([spent('a', 1), spent('b', 2)])).toEqual([]);
		expect(frequentCategories([spent('a', 1), spent('b', 2), spent('c', 3)])).toHaveLength(3);
	});

	it('ignores reimbursements and uncategorised expenses, also for the threshold', () => {
		const history = [
			spent('a', 1),
			spent('a', 2),
			spent('a', 3, true),
			spent('', 4),
			spent('b', 5, true)
		];
		expect(frequentCategories(history)).toEqual([]);
		expect(frequentCategories([...history, spent('b', 6)])).toEqual(['a', 'b']);
	});

	it('keeps the top five', () => {
		const history = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((category, i) =>
			spent(category, i + 1)
		);
		expect(frequentCategories(history)).toHaveLength(5);
	});

	it('lets recent use outweigh older use of the same amount', () => {
		const history = [
			spent('old', 1),
			spent('old', 2),
			spent('old', 3),
			spent('new', 20),
			spent('new', 21),
			spent('new', 22)
		];
		expect(frequentCategories(history)[0]).toBe('new');
	});

	it('follows a changed habit within a stretch of expenses', () => {
		const history = [
			...Array.from({ length: 10 }, (_, i) => spent('old', 1 + i)),
			...Array.from({ length: 12 }, (_, i) => spent('new', 11 + i))
		];
		expect(frequentCategories(history)[0]).toBe('new');
	});

	it('breaks a tie by the most recent use, then by count', () => {
		expect(frequentCategories([spent('a', 1), spent('b', 2), spent('c', 3)])).toEqual([
			'c',
			'b',
			'a'
		]);
	});

	it('uses the list order when expenses carry no dates', () => {
		const history = [spent('a'), spent('b'), spent('c')];
		expect(frequentCategories(history)).toEqual(['c', 'b', 'a']);
	});
});
