import type { LedgerExpense } from './balances.js';
import type { RecurrenceRule } from './types.js';

/**
 * Stats read the stored owed amounts (`LedgerExpense.owed`) and never recompute a split.
 * Reimbursements are excluded from every spending figure. Dates are `YYYY-MM-DD`.
 */
export type StatsCategory = { key: string; grouping: string; name: string };

export type StatsExpense = LedgerExpense & {
	title: string;
	expenseDate: string;
	isReimbursement: boolean;
	category: StatsCategory | null;
};

export type RecurringStatsSeries = {
	rule: RecurrencePeriod;
	status: 'active' | 'paused' | 'ended';
	/** Amount of the series' latest occurrence, in minor units. */
	amount: number;
	isReimbursement: boolean;
};

/** An expense without a category counts as this one (`uncategorized.general`). */
export const UNCATEGORIZED: StatsCategory = {
	key: 'uncategorized.general',
	grouping: 'Uncategorized',
	name: 'General'
};

const newestFirst = (a: { expenseDate: string }, b: { expenseDate: string }) =>
	a.expenseDate < b.expenseDate ? 1 : a.expenseDate > b.expenseDate ? -1 : 0;

const monthOf = (expenseDate: string) => expenseDate.slice(0, 7);

/** Rounds `numerator / denominator` half away from zero; both are safe integers, denominator > 0. */
function divideRound(numerator: number, denominator: number): number {
	const quotient = Math.floor((2 * Math.abs(numerator) + denominator) / (2 * denominator));
	return numerator < 0 ? -quotient : quotient;
}

function owedTo(expense: Pick<LedgerExpense, 'owed'>, participantId: string): number {
	let owed = 0;
	for (const row of expense.owed) if (row.participantId === participantId) owed += row.amount;
	return owed;
}

/** Keeps expenses dated within the inclusive `[from, to]` range; either bound may be omitted. */
export function filterExpensesByDateRange<T extends { expenseDate: string }>(
	expenses: readonly T[],
	from?: string,
	to?: string
): T[] {
	if (!from && !to) return [...expenses];
	return expenses.filter(({ expenseDate }) => {
		if (from && expenseDate < from) return false;
		if (to && expenseDate > to) return false;
		return true;
	});
}

export function getTotalGroupSpending(
	expenses: readonly Pick<StatsExpense, 'amount' | 'isReimbursement'>[]
): number {
	let total = 0;
	for (const expense of expenses) if (!expense.isReimbursement) total += expense.amount;
	return total;
}

export function getTotalActiveUserPaidFor(
	activeParticipantId: string | null,
	expenses: readonly Pick<StatsExpense, 'amount' | 'paidBy' | 'isReimbursement'>[]
): number {
	let total = 0;
	for (const expense of expenses) {
		if (!expense.isReimbursement && expense.paidBy === activeParticipantId) total += expense.amount;
	}
	return total;
}

/** The sum of the participant's stored owed amounts. */
export function getTotalActiveUserShare(
	activeParticipantId: string | null,
	expenses: readonly Pick<StatsExpense, 'owed' | 'isReimbursement'>[]
): number {
	if (activeParticipantId === null) return 0;
	let total = 0;
	for (const expense of expenses) {
		if (!expense.isReimbursement) total += owedTo(expense, activeParticipantId);
	}
	return total;
}

export type CategorySpending = StatsCategory & { total: number };

/**
 * Total spending per category. Categories with a net total of zero are dropped and the result is
 * sorted from highest to lowest spend.
 */
export function getSpendingByCategory(
	expenses: readonly Pick<StatsExpense, 'amount' | 'category' | 'isReimbursement'>[]
): CategorySpending[] {
	const byCategory = new Map<string, CategorySpending>();

	for (const expense of expenses) {
		if (expense.isReimbursement) continue;
		const category = expense.category ?? UNCATEGORIZED;
		const existing = byCategory.get(category.key);
		if (existing) existing.total += expense.amount;
		else byCategory.set(category.key, { ...category, total: expense.amount });
	}

	return [...byCategory.values()]
		.filter((category) => category.total !== 0)
		.sort((a, b) => b.total - a.total);
}

/** The expenses behind one category's total (same matching as `getSpendingByCategory`), newest first. */
export function getExpensesByCategory<
	T extends Pick<StatsExpense, 'category' | 'isReimbursement' | 'expenseDate'>
>(expenses: readonly T[], categoryKey: string): T[] {
	return expenses
		.filter(
			(expense) =>
				!expense.isReimbursement && (expense.category ?? UNCATEGORIZED).key === categoryKey
		)
		.sort(newestFirst);
}

/** The expenses behind one `YYYY-MM` bar of `getSpendingOverTime`, newest first. */
export function getExpensesByMonth<T extends Pick<StatsExpense, 'isReimbursement' | 'expenseDate'>>(
	expenses: readonly T[],
	month: string
): T[] {
	return expenses
		.filter((expense) => !expense.isReimbursement && monthOf(expense.expenseDate) === month)
		.sort(newestFirst);
}

export type ParticipantSpending = {
	participantId: string;
	name: string;
	paid: number;
	paidCount: number;
	share: number;
};

/**
 * What every participant paid, how many expenses they paid, and their share (the sum of their
 * stored owed amounts), in one pass. Sorted by amount paid, descending.
 */
export function getSpendingByParticipant(
	participants: readonly { id: string; name: string }[],
	expenses: readonly Pick<StatsExpense, 'amount' | 'paidBy' | 'owed' | 'isReimbursement'>[]
): ParticipantSpending[] {
	const totals = new Map<string, { paid: number; paidCount: number; share: number }>();
	for (const { id } of participants) totals.set(id, { paid: 0, paidCount: 0, share: 0 });

	for (const expense of expenses) {
		if (expense.isReimbursement) continue;
		const payer = totals.get(expense.paidBy);
		if (payer) {
			payer.paid += expense.amount;
			payer.paidCount += 1;
		}
		for (const { participantId, amount } of expense.owed) {
			const entry = totals.get(participantId);
			if (entry) entry.share += amount;
		}
	}

	return participants
		.map(({ id, name }) => ({ participantId: id, name, ...totals.get(id)! }))
		.sort((a, b) => b.paid - a.paid);
}

export type MonthlySpending = { month: string; total: number };

/**
 * Spending in `YYYY-MM` buckets, with the gaps between the first and last month filled in so the
 * trend reads continuously. Sorted chronologically.
 */
export function getSpendingOverTime(
	expenses: readonly Pick<StatsExpense, 'amount' | 'expenseDate' | 'isReimbursement'>[]
): MonthlySpending[] {
	const totals = new Map<string, number>();
	for (const expense of expenses) {
		if (expense.isReimbursement) continue;
		const month = monthOf(expense.expenseDate);
		totals.set(month, (totals.get(month) ?? 0) + expense.amount);
	}
	if (totals.size === 0) return [];

	const months = [...totals.keys()].sort();
	const [firstYear, firstMonth] = months[0].split('-').map(Number);
	const [lastYear, lastMonth] = months[months.length - 1].split('-').map(Number);

	const result: MonthlySpending[] = [];
	let year = firstYear;
	let month = firstMonth;
	while (year < lastYear || (year === lastYear && month <= lastMonth)) {
		const key = `${year}-${String(month).padStart(2, '0')}`;
		result.push({ month: key, total: totals.get(key) ?? 0 });
		month += 1;
		if (month > 12) {
			month = 1;
			year += 1;
		}
	}
	return result;
}

export type SpendingSummary = {
	expenseCount: number;
	totalSpending: number;
	averageExpense: number;
	largestExpense: { title: string; amount: number } | null;
	firstDate: string | null;
	lastDate: string | null;
};

export function getSpendingSummary(
	expenses: readonly Pick<StatsExpense, 'amount' | 'title' | 'expenseDate' | 'isReimbursement'>[]
): SpendingSummary {
	const relevant = expenses.filter((expense) => !expense.isReimbursement);
	const expenseCount = relevant.length;
	const totalSpending = getTotalGroupSpending(relevant);

	let largestExpense: SpendingSummary['largestExpense'] = null;
	for (const { title, amount } of relevant) {
		if (!largestExpense || amount > largestExpense.amount) largestExpense = { title, amount };
	}

	const dates = relevant.map((expense) => expense.expenseDate).sort();

	return {
		expenseCount,
		totalSpending,
		averageExpense: expenseCount ? divideRound(totalSpending, expenseCount) : 0,
		largestExpense,
		firstDate: dates[0] ?? null,
		lastDate: dates[dates.length - 1] ?? null
	};
}

export type RecurrencePeriod = Exclude<RecurrenceRule, 'NONE'>;

/**
 * Occurrences per average month and year as exact fractions (a year is 365.25 days), so estimates
 * are integer arithmetic. Exhaustive over `RecurrencePeriod`: a new rule fails to compile here.
 */
const PERIOD_FACTORS: Record<
	RecurrencePeriod,
	{ perMonth: [number, number]; perYear: [number, number] }
> = {
	DAILY: { perMonth: [487, 16], perYear: [1461, 4] },
	WEEKLY: { perMonth: [487, 112], perYear: [1461, 28] },
	MONTHLY: { perMonth: [1, 1], perYear: [12, 1] },
	YEARLY: { perMonth: [1, 12], perYear: [1, 1] }
};

const RECURRENCE_PERIODS = Object.keys(PERIOD_FACTORS) as RecurrencePeriod[];

export type CostBasis = 'perMonth' | 'perYear';

/** Cost of one recurring amount per average month or year, in minor units. */
export function recurringCost(amount: number, period: RecurrencePeriod, basis: CostBasis): number {
	const [numerator, denominator] = PERIOD_FACTORS[period][basis];
	return divideRound(amount * numerator, denominator);
}

export type RecurringPeriodStats = { period: RecurrencePeriod; count: number; total: number };

export type RecurringSpending = {
	count: number;
	byPeriod: RecurringPeriodStats[];
	estimatedMonthly: number;
	estimatedYearly: number;
};

/**
 * Summarises the active recurring series: each counts once per period and is normalised into an
 * estimated monthly and yearly cost. The two are computed independently (not monthly x 12) so the
 * monthly rounding does not compound, and rounded once on the exact sum.
 */
export function getRecurringSpending(series: readonly RecurringStatsSeries[]): RecurringSpending {
	const byPeriod = RECURRENCE_PERIODS.map((period) => {
		const matching = series.filter(
			(entry) => entry.status === 'active' && !entry.isReimbursement && entry.rule === period
		);
		return {
			period,
			count: matching.length,
			total: matching.reduce((sum, entry) => sum + entry.amount, 0)
		};
	});

	const estimate = (basis: CostBasis) => {
		const denominators = RECURRENCE_PERIODS.map((period) => PERIOD_FACTORS[period][basis][1]);
		const common = denominators.reduce(lcm, 1);
		const scaled = byPeriod.reduce((sum, { period, total }) => {
			const [numerator, denominator] = PERIOD_FACTORS[period][basis];
			return sum + total * numerator * (common / denominator);
		}, 0);
		return divideRound(scaled, common);
	};

	return {
		count: byPeriod.reduce((sum, { count }) => sum + count, 0),
		byPeriod: byPeriod.filter(({ count }) => count > 0),
		estimatedMonthly: estimate('perMonth'),
		estimatedYearly: estimate('perYear')
	};
}

function gcd(a: number, b: number): number {
	return b === 0 ? a : gcd(b, a % b);
}

function lcm(a: number, b: number): number {
	return (a / gcd(a, b)) * b;
}
