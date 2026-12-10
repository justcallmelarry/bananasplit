import type { RecurrenceRule } from '../types.js';

const pad = (n: number) => String(n).padStart(2, '0');

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * The date after `date` (`YYYY-MM-DD`) on which a `rule` series next produces an expense. A
 * monthly or yearly series falls back to the last day of a shorter month (31 Jan -> 28 Feb).
 */
export function nextOccurrence(date: string, rule: Exclude<RecurrenceRule, 'NONE'>): string | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (!match) return null;
	const [year, month, day] = match.slice(1).map(Number);
	if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;

	if (rule === 'DAILY' || rule === 'WEEKLY') {
		const next = new Date(Date.UTC(year, month - 1, day + (rule === 'DAILY' ? 1 : 7)));
		return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
	}

	const totalMonths = year * 12 + (month - 1) + (rule === 'MONTHLY' ? 1 : 12);
	const nextYear = Math.floor(totalMonths / 12);
	const nextMonth = (totalMonths % 12) + 1;
	return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(day, daysInMonth(nextYear, nextMonth)))}`;
}
