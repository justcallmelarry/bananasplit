import type { RecurrenceRule } from '../types.js';

const pad = (n: number) => String(n).padStart(2, '0');

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parse(date: string): { year: number; month: number; day: number } | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (!match) return null;
	const [year, month, day] = match.slice(1).map(Number);
	if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
	return { year, month, day };
}

/** The day of month a monthly or yearly series keeps to, from the date of its first occurrence. */
export function anchorDayOf(date: string): number | null {
	return parse(date)?.day ?? null;
}

/**
 * The date after `prior` (`YYYY-MM-DD`) on which a `rule` series next produces an expense.
 * `anchorDay` is the day of month a monthly or yearly series keeps to: a shorter month falls back
 * to its last day (31 Jan -> 28 Feb) and the series returns to the anchor afterwards (-> 31 Mar).
 * A yearly 29 February falls back to 28 February in a common year. `NONE` returns `prior`, an
 * unparseable date gives null. Pure UTC calendar arithmetic, so the server's timezone is moot.
 */
export function nextRecurringDate(
	rule: RecurrenceRule,
	prior: string,
	anchorDay?: number
): string | null {
	if (rule === 'NONE') return prior;
	const parsed = parse(prior);
	if (!parsed) return null;
	const { year, month, day } = parsed;

	if (rule === 'DAILY' || rule === 'WEEKLY') {
		const next = new Date(Date.UTC(year, month - 1, day + (rule === 'DAILY' ? 1 : 7)));
		return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
	}

	const totalMonths = year * 12 + (month - 1) + (rule === 'MONTHLY' ? 1 : 12);
	const nextYear = Math.floor(totalMonths / 12);
	const nextMonth = (totalMonths % 12) + 1;
	const anchor = anchorDay && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : day;
	return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(anchor, daysInMonth(nextYear, nextMonth)))}`;
}

/** `nextRecurringDate` for a series that has no stored anchor: the day of `date` is the anchor. */
export function nextOccurrence(date: string, rule: Exclude<RecurrenceRule, 'NONE'>): string | null {
	return nextRecurringDate(rule, date);
}

/**
 * The first occurrence on or after `today` of the series that last produced `prior`: what resuming
 * a paused series without back-filling schedules. Null for an unparseable date.
 */
export function nextRecurringOnOrAfter(
	rule: Exclude<RecurrenceRule, 'NONE'>,
	prior: string,
	anchorDay: number | undefined,
	today: string
): string | null {
	let next = nextRecurringDate(rule, prior, anchorDay);
	while (next !== null && next < today) next = nextRecurringDate(rule, next, anchorDay);
	return next;
}

/**
 * The last day a series may make an occurrence on (bananasplit#164), stored on
 * `recurring_series.end_date`; '' for a series that goes on until it is stopped.
 */
export function mayOccur(endDate: string, next: string | null): boolean {
	if (!next) return false;
	return !endDate || next <= endDate;
}

/**
 * What is still to come of a series that ends on `endDate`, after the occurrence on `prior`: how
 * many and the date of the last. Null without an end date, and when it is further away than `cap`
 * occurrences.
 */
export function remainingOccurrences(
	rule: Exclude<RecurrenceRule, 'NONE'>,
	prior: string,
	anchorDay: number | undefined,
	endDate: string,
	cap = 5000
): { count: number; last: string | null } | null {
	if (!endDate) return null;
	let count = 0;
	let last: string | null = null;
	let next = nextRecurringDate(rule, prior, anchorDay);
	while (mayOccur(endDate, next)) {
		if (count >= cap) return null;
		last = next;
		count++;
		next = nextRecurringDate(rule, next as string, anchorDay);
	}
	return { count, last };
}
