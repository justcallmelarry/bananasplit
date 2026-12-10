import { describe, expect, it } from 'vitest';
import {
	applyMonthlySpendingView,
	getMonthlyCategorySpending,
	type MonthlySpendingExpense
} from './monthly-spending.js';
import { UNCATEGORIZED } from './totals.js';

const categories = {
	diningOut: { key: 'food-and-drink.dining-out', grouping: 'Food and Drink', name: 'Dining Out' },
	groceries: { key: 'food-and-drink.groceries', grouping: 'Food and Drink', name: 'Groceries' },
	rent: { key: 'home.rent', grouping: 'Home', name: 'Rent' }
};

function expense(
	expenseDate: string,
	amount: number,
	category: MonthlySpendingExpense['category'] = categories.diningOut,
	isReimbursement = false
): MonthlySpendingExpense {
	return { amount, category, expenseDate, isReimbursement };
}

describe('getMonthlyCategorySpending', () => {
	it('groups expenses by calendar month', () => {
		const stats = getMonthlyCategorySpending([expense('2026-06-01', 1200)], {
			today: '2026-06-15'
		});

		expect(stats.months).toHaveLength(1);
		expect(stats.months[0]?.key).toBe('2026-06');
		expect(stats.months[0]?.expenseAmount).toBe(1200);
	});

	it('keeps the first and last day of a month in that month', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2026-05-31', 100), expense('2026-06-01', 200), expense('2026-06-30', 300)],
			{ today: '2026-06-30' }
		);

		expect(stats.months.map(({ key, expenseAmount }) => [key, expenseAmount])).toEqual([
			['2026-05', 100],
			['2026-06', 500]
		]);
	});

	it('excludes reimbursements from monthly spending', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2026-06-15', 1200), expense('2026-06-15', 5000, categories.rent, true)],
			{ today: '2026-06-15' }
		);

		expect(stats.months[0]?.expenseAmount).toBe(1200);
		expect(stats.categories).toHaveLength(1);
	});

	it('aggregates category totals correctly', () => {
		const stats = getMonthlyCategorySpending(
			[
				expense('2026-06-01', 1200, categories.diningOut),
				expense('2026-06-02', 800, categories.diningOut),
				expense('2026-06-03', 3000, categories.rent)
			],
			{ grouping: 'category', today: '2026-06-15' }
		);

		expect(
			stats.categories.find((category) => category.key === categories.diningOut.key)
		).toMatchObject({ amount: 2000, expenseAmount: 2000 });
		expect(
			stats.categories.find((category) => category.key === categories.rent.key)?.expenseAmount
		).toBe(3000);
	});

	it('splits expenses and incomes, and nets them in amount', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2026-06-01', 1000), expense('2026-06-02', -400)],
			{ today: '2026-06-15' }
		);

		expect(stats.months[0]).toMatchObject({ amount: 600, expenseAmount: 1000, incomeAmount: -400 });
		expect(stats.maxExpenseAmount).toBe(1000);
	});

	it('files an expense without a category under Uncategorized', () => {
		const stats = getMonthlyCategorySpending([expense('2026-06-01', 100, null)], {
			grouping: 'category',
			today: '2026-06-15'
		});

		expect(stats.categories).toMatchObject([
			{ key: UNCATEGORIZED.key, grouping: 'Uncategorized', name: 'General' }
		]);
	});

	it('sorts months chronologically and fills empty months in range', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2026-01-15', 1200), expense('2026-03-15', 800)],
			{ today: '2026-03-20' }
		);

		expect(stats.months.map((month) => month.key)).toEqual(['2026-01', '2026-02', '2026-03']);
		expect(stats.months[1]?.expenseAmount).toBe(0);
	});

	it('crosses a year boundary', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2025-11-15', 1200), expense('2026-02-15', 800)],
			{ today: '2026-02-20' }
		);

		expect(stats.months.map((month) => month.key)).toEqual([
			'2025-11',
			'2025-12',
			'2026-01',
			'2026-02'
		]);
	});

	it('extends the window through the current month when the group is inactive', () => {
		const stats = getMonthlyCategorySpending([expense('2025-06-15', 1200)], {
			today: '2026-09-07'
		});

		expect(stats.months[0]?.key).toBe('2025-06');
		expect(stats.months[stats.months.length - 1]?.key).toBe('2026-09');
		expect(stats.months[stats.months.length - 1]?.expenseAmount).toBe(0);
	});

	it('stops at an explicit to date so a past range is not padded to today', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2026-01-15', 1200), expense('2026-03-15', 800)],
			{ today: '2026-09-07', to: '2026-03-31' }
		);

		expect(stats.months.map((month) => month.key)).toEqual(['2026-01', '2026-02', '2026-03']);
	});

	it('fills from an explicit from date even before the first expense', () => {
		const stats = getMonthlyCategorySpending([expense('2026-03-15', 800)], {
			today: '2026-03-20',
			from: '2026-01-01',
			to: '2026-03-31'
		});

		expect(stats.months.map((month) => month.key)).toEqual(['2026-01', '2026-02', '2026-03']);
		expect(stats.months[0]?.expenseAmount).toBe(0);
	});

	it('leaves out expenses outside an explicit range', () => {
		const stats = getMonthlyCategorySpending(
			[expense('2026-01-15', 1200), expense('2026-03-15', 800)],
			{ today: '2026-03-20', from: '2026-03-01' }
		);

		expect(stats.months.map((month) => month.key)).toEqual(['2026-03']);
		expect(stats.categories[0]?.expenseAmount).toBe(800);
	});

	it('is empty without spending', () => {
		const empty = { months: [], categories: [], maxExpenseAmount: 0 };

		expect(getMonthlyCategorySpending([], { today: '2026-06-15' })).toEqual(empty);
		expect(
			getMonthlyCategorySpending([expense('2026-06-01', 100, categories.rent, true)], {
				today: '2026-06-15'
			})
		).toEqual(empty);
	});

	it('supports category group and detailed category modes', () => {
		const expenses = [
			expense('2026-06-01', 1200, categories.diningOut),
			expense('2026-06-02', 800, categories.groceries)
		];
		const today = '2026-06-15';

		const groupedStats = getMonthlyCategorySpending(expenses, { grouping: 'categoryGroup', today });
		const detailedStats = getMonthlyCategorySpending(expenses, { grouping: 'category', today });

		expect(groupedStats.categories).toMatchObject([
			{ key: 'Food and Drink', categoryKey: null, expenseAmount: 2000 }
		]);
		expect(detailedStats.categories.map((category) => category.key).sort()).toEqual([
			categories.diningOut.key,
			categories.groceries.key
		]);
	});

	it('orders categories by spend, then by key', () => {
		const stats = getMonthlyCategorySpending(
			[
				expense('2026-06-01', 100, categories.rent),
				expense('2026-06-01', 100, categories.groceries),
				expense('2026-06-01', 500, categories.diningOut)
			],
			{ grouping: 'category', today: '2026-06-15' }
		);

		expect(stats.categories.map((category) => category.key)).toEqual([
			categories.diningOut.key,
			categories.groceries.key,
			categories.rent.key
		]);
	});

	it('defaults today to the local date', () => {
		const stats = getMonthlyCategorySpending([expense('2000-01-15', 100)]);

		expect(stats.months[0]?.key).toBe('2000-01');
		expect(stats.months.length).toBeGreaterThan(300);
	});
});

describe('applyMonthlySpendingView', () => {
	const expenses = [
		expense('2026-01-15', 1200, categories.diningOut),
		expense('2026-06-15', 800, categories.groceries),
		expense('2026-06-16', 300, categories.rent),
		expense('2026-06-17', -100, categories.groceries)
	];
	const today = '2026-06-15';

	it('can apply grouping onto a category-level payload', () => {
		const full = getMonthlyCategorySpending(expenses, { grouping: 'category', today });

		expect(applyMonthlySpendingView(full, { grouping: 'categoryGroup' })).toEqual(
			getMonthlyCategorySpending(expenses, { grouping: 'categoryGroup', today })
		);
	});

	it('keeps the detailed view unchanged', () => {
		const full = getMonthlyCategorySpending(expenses, { grouping: 'category', today });

		expect(applyMonthlySpendingView(full, { grouping: 'category' })).toEqual(full);
	});

	it('does not mutate its input', () => {
		const full = getMonthlyCategorySpending(expenses, { grouping: 'category', today });
		const snapshot = structuredClone(full);

		applyMonthlySpendingView(full, { grouping: 'categoryGroup' });

		expect(full).toEqual(snapshot);
	});

	it('returns an empty result for an empty payload', () => {
		expect(applyMonthlySpendingView({ months: [], categories: [], maxExpenseAmount: 0 })).toEqual({
			months: [],
			categories: [],
			maxExpenseAmount: 0
		});
	});
});
