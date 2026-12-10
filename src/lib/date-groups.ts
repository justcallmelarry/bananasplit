import dayjs, { type Dayjs } from 'dayjs';
import { dateOnlyToLocalDate } from './format.js';

/**
 * First day of the week for a locale in dayjs' convention (0 = Sunday ... 6 = Saturday), from the
 * platform's `Intl.Locale` week info (Monday for `de-DE`, Sunday for `en-US`). Falls back to
 * Monday when the locale is missing, malformed or the engine has no week info.
 */
export function getWeekStartsOn(locale: string | undefined): number {
	try {
		const intlLocale = new Intl.Locale(locale as string) as Intl.Locale & {
			getWeekInfo?: () => { firstDay: number };
			weekInfo?: { firstDay: number };
		};
		// `firstDay` is 1..7 (Monday..Sunday); dayjs counts 0..6 from Sunday
		const firstDay = intlLocale.getWeekInfo?.().firstDay ?? intlLocale.weekInfo?.firstDay;
		if (firstDay) return firstDay % 7;
	} catch {
		// unsupported or missing locale: use the default
	}
	return 1;
}

/** Independent of dayjs' global locale, so the result is deterministic. */
function startOfWeek(date: Dayjs, weekStartsOn: number): Dayjs {
	const diff = (date.day() - weekStartsOn + 7) % 7;
	return date.subtract(diff, 'day').startOf('day');
}

/** Whether `a` and `b` fall in the same week; the week starts on `weekStartsOn` (0 = Sunday). */
export function isSameWeek(a: Dayjs, b: Dayjs, weekStartsOn: number): boolean {
	return startOfWeek(a, weekStartsOn).isSame(startOfWeek(b, weekStartsOn), 'day');
}

export const EXPENSE_GROUPS = {
	UPCOMING: 'upcoming',
	THIS_WEEK: 'thisWeek',
	EARLIER_THIS_MONTH: 'earlierThisMonth',
	LAST_MONTH: 'lastMonth',
	EARLIER_THIS_YEAR: 'earlierThisYear',
	LAST_YEAR: 'lastYear',
	OLDER: 'older'
} as const;

export type ExpenseGroup = (typeof EXPENSE_GROUPS)[keyof typeof EXPENSE_GROUPS];

export function getExpenseGroup(date: Dayjs, today: Dayjs, weekStartsOn: number): ExpenseGroup {
	if (today.isBefore(date)) return EXPENSE_GROUPS.UPCOMING;
	if (isSameWeek(today, date, weekStartsOn)) return EXPENSE_GROUPS.THIS_WEEK;
	if (today.isSame(date, 'month')) return EXPENSE_GROUPS.EARLIER_THIS_MONTH;
	if (today.subtract(1, 'month').isSame(date, 'month')) return EXPENSE_GROUPS.LAST_MONTH;
	if (today.isSame(date, 'year')) return EXPENSE_GROUPS.EARLIER_THIS_YEAR;
	if (today.subtract(1, 'year').isSame(date, 'year')) return EXPENSE_GROUPS.LAST_YEAR;
	return EXPENSE_GROUPS.OLDER;
}

/**
 * Buckets expenses by the group their `expenseDate` (`YYYY-MM-DD`) falls into, keeping the input
 * order inside each bucket. The date is read as its own calendar day (`dateOnlyToLocalDate`), so
 * the bucket never shifts with the timezone. `today` is a parameter to keep the result
 * deterministic.
 */
export function getGroupedExpensesByDate<T extends { expenseDate: string }>(
	expenses: readonly T[],
	today: Dayjs,
	weekStartsOn: number
): Partial<Record<ExpenseGroup, T[]>> {
	const grouped: Partial<Record<ExpenseGroup, T[]>> = {};
	for (const expense of expenses) {
		const group = getExpenseGroup(
			dayjs(dateOnlyToLocalDate(expense.expenseDate)),
			today,
			weekStartsOn
		);
		(grouped[group] ??= []).push(expense);
	}
	return grouped;
}
