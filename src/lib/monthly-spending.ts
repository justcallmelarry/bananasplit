import { UNCATEGORIZED, type StatsCategory, type StatsExpense } from './totals.js';

export const monthlySpendingGroupingOptions = ['categoryGroup', 'category'] as const;

export type MonthlySpendingGrouping = (typeof monthlySpendingGroupingOptions)[number];

/** The `StatsExpense` fields this chart reads; `expenseDate` is `YYYY-MM-DD`. */
export type MonthlySpendingExpense = Pick<
	StatsExpense,
	'amount' | 'category' | 'expenseDate' | 'isReimbursement'
>;

export type MonthlySpendingCategory = {
	/** The category group when grouped, otherwise the category key. */
	key: string;
	/** Null when several categories are rolled up into their group. */
	categoryKey: string | null;
	grouping: string;
	name: string;
	amount: number;
	expenseAmount: number;
	incomeAmount: number;
};

export type MonthlySpendingMonth = {
	key: string;
	year: number;
	month: number;
	amount: number;
	expenseAmount: number;
	incomeAmount: number;
	categories: MonthlySpendingCategory[];
};

export type MonthlyCategorySpending = {
	months: MonthlySpendingMonth[];
	categories: MonthlySpendingCategory[];
	maxExpenseAmount: number;
};

/** `month` is 0-based, like `Date#getMonth`. */
type MonthParts = { year: number; month: number };

const EMPTY: MonthlyCategorySpending = { months: [], categories: [], maxExpenseAmount: 0 };

/**
 * Spending per calendar month and category, with every month between the first and the last
 * filled in. The window ends at the later of the last expense and `today` unless `to` is given,
 * and starts at the first expense unless `from` is given. `today` defaults to the local date.
 */
export function getMonthlyCategorySpending(
	expenses: readonly MonthlySpendingExpense[],
	options: {
		grouping?: MonthlySpendingGrouping;
		today?: string;
		from?: string;
		to?: string;
	} = {}
): MonthlyCategorySpending {
	const grouping = options.grouping ?? 'categoryGroup';
	const spending = expenses.filter((expense) => !expense.isReimbursement);
	if (spending.length === 0) return { ...EMPTY };

	const expenseMonthKeys = spending.map((expense) => monthKeyOfDate(expense.expenseDate));
	const firstExpenseMonthKey = expenseMonthKeys.reduce((first, key) => (key < first ? key : first));
	const lastExpenseMonthKey = expenseMonthKeys.reduce((last, key) => (key > last ? key : last));

	const todayMonthKey = monthKeyOfDate(options.today ?? localToday());
	const firstMonth = options.from
		? partsFromKey(monthKeyOfDate(options.from))
		: partsFromKey(firstExpenseMonthKey);
	const lastMonth = options.to
		? partsFromKey(monthKeyOfDate(options.to))
		: partsFromKey(lastExpenseMonthKey >= todayMonthKey ? lastExpenseMonthKey : todayMonthKey);

	const months = new Map<string, MutableMonth>();
	for (const key of monthKeysBetween(firstMonth, lastMonth)) {
		const { year, month } = partsFromKey(key);
		months.set(key, {
			key,
			year,
			month,
			amount: 0,
			expenseAmount: 0,
			incomeAmount: 0,
			categories: new Map()
		});
	}

	const categoryTotals = new Map<string, MonthlySpendingCategory>();
	for (const expense of spending) {
		const month = months.get(monthKeyOfDate(expense.expenseDate));
		if (!month) continue;
		const category = categoryFor(expense.category, grouping);
		addAmount(month, expense.amount);
		addAmount(getOrCreate(month.categories, category), expense.amount);
		addAmount(getOrCreate(categoryTotals, category), expense.amount);
	}

	return toResult(
		[...months.values()].map(({ categories, ...month }) => ({
			...month,
			categories: sortCategories([...categories.values()])
		})),
		categoryTotals
	);
}

/**
 * Applies the grouping to the category-level result of `getMonthlyCategorySpending` so toggling
 * between the detailed and the grouped view needs no recomputation from the expenses.
 */
export function applyMonthlySpendingView(
	stats: MonthlyCategorySpending,
	options: { grouping?: MonthlySpendingGrouping } = {}
): MonthlyCategorySpending {
	const grouping = options.grouping ?? 'categoryGroup';
	if (stats.months.length === 0) return { ...EMPTY };

	const categoryTotals = new Map<string, MonthlySpendingCategory>();
	const months = stats.months.map((month) => {
		const categories =
			grouping === 'categoryGroup'
				? rollUp(month.categories)
				: sortCategories(month.categories.map((category) => ({ ...category })));
		for (const category of categories) addCategory(categoryTotals, category);
		return { ...month, categories };
	});

	return toResult(months, categoryTotals);
}

type MutableMonth = Omit<MonthlySpendingMonth, 'categories'> & {
	categories: Map<string, MonthlySpendingCategory>;
};

function toResult(
	months: MonthlySpendingMonth[],
	categoryTotals: Map<string, MonthlySpendingCategory>
): MonthlyCategorySpending {
	return {
		months,
		categories: sortCategories([...categoryTotals.values()]),
		maxExpenseAmount: Math.max(0, ...months.map((month) => month.expenseAmount))
	};
}

function addAmount(
	target: Pick<MonthlySpendingCategory, 'amount' | 'expenseAmount' | 'incomeAmount'>,
	amount: number
) {
	target.amount += amount;
	target.expenseAmount += Math.max(amount, 0);
	target.incomeAmount += Math.min(amount, 0);
}

function getOrCreate(
	categories: Map<string, MonthlySpendingCategory>,
	category: MonthlySpendingCategory
) {
	let existing = categories.get(category.key);
	if (!existing) {
		existing = { ...category };
		categories.set(category.key, existing);
	}
	return existing;
}

function categoryFor(
	category: StatsCategory | null,
	grouping: MonthlySpendingGrouping
): MonthlySpendingCategory {
	const { key, grouping: group, name } = category ?? UNCATEGORIZED;
	const empty = { amount: 0, expenseAmount: 0, incomeAmount: 0 };
	if (grouping === 'categoryGroup') {
		return { key: group, categoryKey: null, grouping: group, name: group, ...empty };
	}
	return { key, categoryKey: key, grouping: group, name, ...empty };
}

function rollUp(categories: readonly MonthlySpendingCategory[]) {
	const groups = new Map<string, MonthlySpendingCategory>();
	for (const category of categories) {
		addCategory(groups, {
			...category,
			key: category.grouping,
			categoryKey: null,
			name: category.grouping
		});
	}
	return sortCategories([...groups.values()]);
}

function addCategory(
	totals: Map<string, MonthlySpendingCategory>,
	category: MonthlySpendingCategory
) {
	const existing = totals.get(category.key);
	if (!existing) {
		totals.set(category.key, { ...category });
		return;
	}
	existing.amount += category.amount;
	existing.expenseAmount += category.expenseAmount;
	existing.incomeAmount += category.incomeAmount;
}

/** Highest spend first; ties by key in code-point order so the result never depends on the locale. */
function sortCategories(categories: MonthlySpendingCategory[]) {
	return categories.sort(
		(a, b) => b.expenseAmount - a.expenseAmount || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
	);
}

function localToday(): string {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const monthKeyOfDate = (date: string) => date.slice(0, 7);

function partsFromKey(monthKey: string): MonthParts {
	const [year, month] = monthKey.split('-').map(Number);
	return { year, month: month - 1 };
}

function monthKeyOf({ year, month }: MonthParts) {
	return `${year}-${String(month + 1).padStart(2, '0')}`;
}

function monthKeysBetween(start: MonthParts, end: MonthParts): string[] {
	const last = monthKeyOf(end);
	const keys: string[] = [];
	let current = start;
	while (monthKeyOf(current) <= last) {
		keys.push(monthKeyOf(current));
		const next = new Date(Date.UTC(current.year, current.month + 1, 1));
		current = { year: next.getUTCFullYear(), month: next.getUTCMonth() };
	}
	return keys;
}
