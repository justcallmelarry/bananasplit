import type { ExpenseRow, SeriesRow } from '../db/types.js';
import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '../pb-errors.js';
import { getRecurringSpending } from '../totals.js';
import { nextRecurringDate } from './recurrence.js';
import { summarizePaidFor, type PaidForSummary } from './expense-list.js';

export type SeriesStatus = SeriesRow['status'];
export type SeriesFilter = SeriesStatus | 'all';
export type SeriesSort = 'next' | 'name' | 'amount';

export const SERIES_FILTERS: readonly SeriesFilter[] = ['active', 'paused', 'ended', 'all'];
export const SERIES_SORTS: readonly SeriesSort[] = ['next', 'name', 'amount'];

/** One series with what its latest occurrence says about it (the template future ones copy). */
export type RecurringRow = {
	series: SeriesRow;
	/** The latest occurrence; null when it was deleted, which ends the series. */
	template: ExpenseRow | null;
	title: string;
	/** Minor units of the template, null without one. */
	amount: number | null;
	categoryId: string;
	/** `YYYY-MM-DD` of the latest occurrence, `''` without a template. */
	lastDate: string;
	/** `''` unless the series is active. */
	nextDate: string;
	paidFor: PaidForSummary | null;
	/** The participant linked to the account that created it, if there still is one. */
	createdBy: string | null;
	/** An active series falls behind when `nextDate` is not in the future. */
	overdue: boolean;
};

/**
 * Joins each series with its template and the people around it. `unknownTitle` stands in for a
 * series whose latest occurrence is gone.
 */
export function buildRecurringRows(input: {
	series: readonly SeriesRow[];
	expenses: readonly ExpenseRow[];
	participants: readonly { id: string; name: string; user: string }[];
	today: string;
	unknownTitle: string;
}): RecurringRow[] {
	const expenses = new Map(input.expenses.map((expense) => [expense.id, expense]));
	const byUser = new Map(input.participants.filter((p) => p.user).map((p) => [p.user, p.name]));
	return input.series.map((series) => {
		const template = series.last_expense ? (expenses.get(series.last_expense) ?? null) : null;
		const nextDate = series.status === 'active' ? series.next_date : '';
		return {
			series,
			template,
			title: template?.title ?? input.unknownTitle,
			amount: template ? template.amount : null,
			categoryId: template?.category ?? '',
			lastDate: template?.expense_date ?? '',
			nextDate,
			paidFor: template ? summarizePaidFor(template, input.participants) : null,
			createdBy: byUser.get(series.created_by) ?? null,
			overdue: nextDate !== '' && nextDate <= input.today
		};
	});
}

export function seriesCounts(rows: readonly RecurringRow[]): Record<SeriesFilter, number> {
	const counts: Record<SeriesFilter, number> = { active: 0, paused: 0, ended: 0, all: rows.length };
	for (const row of rows) counts[row.series.status]++;
	return counts;
}

export function filterSeries(rows: readonly RecurringRow[], filter: SeriesFilter): RecurringRow[] {
	return filter === 'all' ? [...rows] : rows.filter((row) => row.series.status === filter);
}

/**
 * `next`: soonest first, series without a next date after those, by name. `name`: A to Z.
 * `amount`: largest first. Ties fall back to the name, then the id, so the order is stable.
 */
export function sortSeries(rows: readonly RecurringRow[], sort: SeriesSort): RecurringRow[] {
	const byName = (a: RecurringRow, b: RecurringRow) =>
		a.title.localeCompare(b.title) || a.series.id.localeCompare(b.series.id);
	const compare: Record<SeriesSort, (a: RecurringRow, b: RecurringRow) => number> = {
		next: (a, b) => {
			if (a.nextDate === b.nextDate) return byName(a, b);
			if (a.nextDate === '') return 1;
			if (b.nextDate === '') return -1;
			return a.nextDate < b.nextDate ? -1 : 1;
		},
		name: byName,
		amount: (a, b) => (b.amount ?? -Infinity) - (a.amount ?? -Infinity) || byName(a, b)
	};
	return [...rows].sort(compare[sort]);
}

/**
 * The normalised cost of the active series per average month and year, in the group's currency
 * and in integer minor units (`recurringCost`: a 365.25-day year as exact fractions, rounded once
 * half away from zero). The same figures as the stats card.
 */
export function recurringCostSummary(rows: readonly RecurringRow[]) {
	const spending = getRecurringSpending(
		rows.flatMap((row) =>
			row.template
				? [
						{
							rule: row.series.rule,
							status: row.series.status,
							amount: row.template.amount,
							isReimbursement: row.template.is_reimbursement
						}
					]
				: []
		)
	);
	return {
		count: spending.count,
		monthly: spending.estimatedMonthly,
		yearly: spending.estimatedYearly
	};
}

/**
 * Whether resuming this series without skipping would create expenses: the occurrence after the
 * latest one is already in the past. Only then does resuming have a choice to ask about.
 */
export function hasMissedPeriods(row: RecurringRow, today: string): boolean {
	if (!row.template) return false;
	const next = nextRecurringDate(
		row.series.rule,
		row.lastDate,
		row.series.anchor_day > 0 ? row.series.anchor_day : undefined
	);
	return next !== null && next < today;
}

export type SeriesAction = 'edit' | 'occurrences' | 'pause' | 'resume' | 'stop';

/** What the row's menu offers for its status. Stopping is for the living, editing for those with a template. */
export function seriesActions(row: RecurringRow): SeriesAction[] {
	const actions: SeriesAction[] = [];
	if (row.template) actions.push('edit');
	actions.push('occurrences');
	if (row.series.status === 'active') actions.push('pause');
	if (row.series.status === 'paused') actions.push('resume');
	if (row.series.status !== 'ended') actions.push('stop');
	return actions;
}

/** Actions that change the schedule on the server; the others only navigate. */
export const isOnlineOnly = (action: SeriesAction) => action !== 'edit' && action !== 'occurrences';

export type Cadence = {
	rule: SeriesRow['rule'];
	/** Day of month for monthly and yearly series. */
	day: number | null;
	/** 1-12, yearly only. */
	month: number | null;
};

/**
 * The cadence of a series. Monthly and yearly keep to the anchor day (31 stays 31 even when a
 * short month has to use the 28th); a yearly series' month is the latest occurrence's.
 */
export function cadenceOf(
	series: Pick<SeriesRow, 'rule' | 'anchor_day'>,
	lastDate: string
): Cadence {
	const month = /^\d{4}-(\d{2})-\d{2}$/.exec(lastDate)?.[1];
	const day = series.anchor_day > 0 ? series.anchor_day : null;
	return {
		rule: series.rule,
		day: series.rule === 'MONTHLY' || series.rule === 'YEARLY' ? day : null,
		month: series.rule === 'YEARLY' && month ? Number(month) : null
	};
}

/** English ordinal: 1st, 2nd, 3rd, 4th, 11th, 22nd. */
export function ordinal(n: number, locale = 'en'): string {
	const suffixes: Record<string, string> = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
	const category = new Intl.PluralRules(locale, { type: 'ordinal' }).select(n);
	return `${n}${suffixes[category] ?? 'th'}`;
}

/**
 * "Every day", "Every week", "Every month on the 31st", "Every year on 29 Feb". Phrases are
 * English until the i18n ticket moves them into message files; `locale` only names the month.
 */
export function cadenceText(cadence: Cadence, locale = 'en'): string {
	switch (cadence.rule) {
		case 'DAILY':
			return 'Every day';
		case 'WEEKLY':
			return 'Every week';
		case 'MONTHLY':
			return cadence.day ? `Every month on the ${ordinal(cadence.day)}` : 'Every month';
		case 'YEARLY': {
			if (!cadence.day || !cadence.month) return 'Every year';
			const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
				new Date(Date.UTC(2001, cadence.month - 1, 1))
			);
			return `Every year on ${cadence.day} ${month}`;
		}
	}
}

const MESSAGES: Record<string, string> = {
	ended: 'This recurring expense has ended and cannot be changed.',
	empty: 'There is no expense left to repeat, so it cannot be resumed.'
};

/** A sentence for a failed series action, from the server's code or the HTTP status. */
export function seriesErrorMessage(err: unknown, fallback: string): string {
	if (isNetworkError(err))
		return "You're offline. Changing a recurring expense needs a connection.";
	if (isRateLimited(err)) return 'Too many requests. Wait a moment and try again.';
	for (const code of Object.values(pbFieldCodes(err))) if (MESSAGES[code]) return MESSAGES[code];
	if (errorStatus(err) === 404)
		return 'That recurring expense no longer exists. Reload and try again.';
	return fallback;
}
