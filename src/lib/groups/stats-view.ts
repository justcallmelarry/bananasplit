import type { CategoryRow, ExpenseRow } from '../db/types.js';
import type { MonthlyCategorySpending } from '../monthly-spending.js';
import { expenseRowToStats } from '../pb-mappers.js';
import { UNCATEGORIZED, type StatsCategory, type StatsExpense } from '../totals.js';
import { categoryLabel, groupingLabel } from './category-names.js';

export function toStatsExpenses(
	expenses: readonly ExpenseRow[],
	categories: readonly CategoryRow[]
): StatsExpense[] {
	const byId = new Map<string, StatsCategory>(
		categories.map(({ id, key, grouping, name }) => [
			id,
			{ key, grouping, name: categoryLabel(key, name) }
		])
	);
	// An expense without a category is counted as "General", which has no row to translate.
	byId.set('', { ...UNCATEGORIZED, name: categoryLabel(UNCATEGORIZED.key, UNCATEGORIZED.name) });
	return expenses.map((expense) => expenseRowToStats(expense, byId));
}

/** `amount` as a fraction of `total`; zero when there is nothing to divide. */
export const shareOf = (amount: number, total: number) => (total > 0 ? amount / total : 0);

/** A `YYYY-MM` key as a month label in the format locale. */
export function formatMonthKey(
	key: string,
	locale: string | undefined,
	style: 'short' | 'long' = 'short'
): string {
	const [year, month] = key.split('-').map(Number);
	return new Intl.DateTimeFormat(locale, {
		month: style,
		year: style === 'short' ? '2-digit' : 'numeric',
		timeZone: 'UTC'
	}).format(new Date(Date.UTC(year, month - 1, 1)));
}

export const OTHER_SERIES = '__other';

/** The `--chart-N` tokens, in order; five is all the palette keeps colour-blind-safe. */
export const CHART_COLORS = [
	'var(--chart-1)',
	'var(--chart-2)',
	'var(--chart-3)',
	'var(--chart-4)',
	'var(--chart-5)'
] as const;

export type StackSeries = { key: string; name: string; color: string; total: number };

export type StackRow = { month: string; total: number; values: Record<string, number> };

export type StackedMonths = { series: StackSeries[]; rows: StackRow[] };

/**
 * Reshapes the monthly category view for a stacked bar chart: the biggest categories keep a
 * colour each and the rest share the last one as "other", so the palette is never reused.
 */
export function stackMonthlySpending(
	spending: MonthlyCategorySpending,
	otherName: string,
	maxNamed = CHART_COLORS.length - 1
): StackedMonths {
	const ranked = spending.categories.filter((category) => category.expenseAmount > 0);
	const named = ranked.length > CHART_COLORS.length ? ranked.slice(0, maxNamed) : ranked;
	const namedKeys = new Set(named.map((category) => category.key));
	const series: StackSeries[] = named.map((category, index) => ({
		key: category.key,
		name: category.categoryKey === null ? groupingLabel(category.name) : category.name,
		color: CHART_COLORS[index],
		total: category.expenseAmount
	}));
	const otherTotal = ranked
		.filter((category) => !namedKeys.has(category.key))
		.reduce((sum, category) => sum + category.expenseAmount, 0);
	if (otherTotal > 0) {
		series.push({
			key: OTHER_SERIES,
			name: otherName,
			color: CHART_COLORS[CHART_COLORS.length - 1],
			total: otherTotal
		});
	}

	const rows = spending.months.map((month) => {
		const values: Record<string, number> = Object.fromEntries(series.map(({ key }) => [key, 0]));
		for (const category of month.categories) {
			if (category.expenseAmount <= 0) continue;
			const key = namedKeys.has(category.key) ? category.key : OTHER_SERIES;
			if (key in values) values[key] += category.expenseAmount;
		}
		return { month: month.key, total: month.expenseAmount, values };
	});
	return { series, rows };
}
