import { formatPercent } from '../format.js';
import { describe, expect, it } from 'vitest';
import { getMonthlyCategorySpending } from '../monthly-spending.js';
import type { StatsCategory, StatsExpense } from '../totals.js';
import {
	CHART_COLORS,
	formatMonthKey,
	OTHER_SERIES,
	shareOf,
	stackMonthlySpending,
	toStatsExpenses
} from './stats-view.js';
import type { CategoryRow, ExpenseRow } from '../db/types.js';

const category = (name: string, grouping = 'Food'): StatsCategory => ({
	key: `${grouping.toLowerCase()}.${name.toLowerCase()}`,
	grouping,
	name
});

const expense = (
	id: string,
	amount: number,
	expenseDate: string,
	cat: StatsCategory | null
): StatsExpense => ({
	id,
	amount,
	paidBy: 'a',
	owed: [{ participantId: 'a', amount }],
	title: id,
	expenseDate,
	isReimbursement: false,
	category: cat
});

describe('shareOf and formatPercent', () => {
	it('divides, and is zero without a total', () => {
		expect(shareOf(25, 100)).toBe(0.25);
		expect(shareOf(5, 0)).toBe(0);
	});

	it('writes a whole percentage in the locale', () => {
		expect(formatPercent(0.256, 'en-US')).toBe('26%');
		expect(formatPercent(0.256, 'de-DE')).toBe('26\u00a0%');
	});
});

describe('formatMonthKey', () => {
	it('names the month in the locale without shifting it by timezone', () => {
		expect(formatMonthKey('2026-01', 'en-US')).toBe('Jan 26');
		expect(formatMonthKey('2026-12', 'en-US', 'long')).toBe('December 2026');
		expect(formatMonthKey('2026-03', 'fi-FI', 'long')).toBe('maaliskuu 2026');
	});
});

describe('toStatsExpenses', () => {
	it('joins the category and leaves an unknown one empty', () => {
		const categories = [
			{ id: 'c1', key: 'food.groceries', grouping: 'Food', name: 'Groceries' }
		] as CategoryRow[];
		const row = (id: string, categoryId: string) =>
			({
				id,
				title: id,
				amount: 100,
				paid_by: 'a',
				paid_for: [{ participant: 'a', amount: 100 }],
				expense_date: '2026-02-03',
				is_reimbursement: false,
				category: categoryId
			}) as unknown as ExpenseRow;
		const [known, unknown] = toStatsExpenses([row('e1', 'c1'), row('e2', 'gone')], categories);
		expect(known.category).toEqual({ key: 'food.groceries', grouping: 'Food', name: 'Groceries' });
		expect(unknown.category).toBeNull();
	});
});

describe('stackMonthlySpending', () => {
	const options = { grouping: 'category' as const, today: '2026-03-15' };

	it('gives every category its own colour while there are at most five', () => {
		const cats = ['A', 'B', 'C', 'D', 'E'].map((name) => category(name));
		const expenses = cats.map((cat, index) =>
			expense(cat.name, (index + 1) * 100, '2026-01-10', cat)
		);
		const stacked = stackMonthlySpending(getMonthlyCategorySpending(expenses, options), 'Other');
		expect(stacked.series.map((s) => s.name)).toEqual(['E', 'D', 'C', 'B', 'A']);
		expect(stacked.series.map((s) => s.color)).toEqual([...CHART_COLORS]);
		expect(stacked.series.some((s) => s.key === OTHER_SERIES)).toBe(false);
	});

	it('rolls the rest into other past five, and keeps every month total', () => {
		const cats = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => category(name));
		const expenses = [
			...cats.map((cat, index) => expense(cat.name, (index + 1) * 100, '2026-01-10', cat)),
			expense('late', 50, '2026-03-01', cats[6])
		];
		const stacked = stackMonthlySpending(getMonthlyCategorySpending(expenses, options), 'Other');
		expect(stacked.series.map((s) => s.name)).toEqual(['G', 'F', 'E', 'D', 'Other']);
		expect(stacked.series.at(-1)).toMatchObject({ key: OTHER_SERIES, total: 600 });
		expect(stacked.rows.map((row) => row.month)).toEqual(['2026-01', '2026-02', '2026-03']);
		expect(stacked.rows[0].values).toEqual({
			'food.g': 700,
			'food.f': 600,
			'food.e': 500,
			'food.d': 400,
			[OTHER_SERIES]: 600
		});
		expect(stacked.rows[1].total).toBe(0);
		for (const row of stacked.rows) {
			expect(Object.values(row.values).reduce((a, b) => a + b, 0)).toBe(row.total);
		}
	});

	it('is empty without spending', () => {
		expect(stackMonthlySpending(getMonthlyCategorySpending([], options), 'Other')).toEqual({
			series: [],
			rows: []
		});
	});
});
