import dayjs from 'dayjs';
import { describe, expect, it } from 'vitest';
import {
	EXPENSE_GROUPS,
	getExpenseGroup,
	getGroupedExpensesByDate,
	getWeekStartsOn,
	isSameWeek
} from './date-groups.js';

describe('getWeekStartsOn', () => {
	it('returns Monday (1) for German locale', () => {
		expect(getWeekStartsOn('de-DE')).toBe(1);
	});

	it('returns Sunday (0) for US English locale', () => {
		expect(getWeekStartsOn('en-US')).toBe(0);
	});

	it('returns Saturday (6) where the week starts on Saturday', () => {
		expect(getWeekStartsOn('ar-EG')).toBe(6);
	});

	it('falls back to Monday (1) when the locale is missing or cannot be parsed', () => {
		expect(getWeekStartsOn('')).toBe(1);
		expect(getWeekStartsOn(undefined)).toBe(1);
	});
});

describe('isSameWeek', () => {
	// 2024-01-01 is a Monday, 2024-01-07 a Sunday, 2024-01-08 the next Monday.
	const monday = dayjs('2024-01-01');
	const sameSunday = dayjs('2024-01-07');
	const nextMonday = dayjs('2024-01-08');
	const previousSunday = dayjs('2023-12-31');

	describe('with a Monday-based week (weekStartsOn = 1)', () => {
		it('groups Monday through the following Sunday together', () => {
			expect(isSameWeek(monday, sameSunday, 1)).toBe(true);
		});

		it('does not group the Sunday before Monday into the same week', () => {
			expect(isSameWeek(monday, previousSunday, 1)).toBe(false);
		});

		it('starts a new week on the following Monday', () => {
			expect(isSameWeek(monday, nextMonday, 1)).toBe(false);
		});
	});

	describe('with a Sunday-based week (weekStartsOn = 0)', () => {
		it('groups the Sunday before Monday into the same week', () => {
			expect(isSameWeek(monday, previousSunday, 0)).toBe(true);
		});

		it('does not group Monday with the following Sunday', () => {
			expect(isSameWeek(monday, sameSunday, 0)).toBe(false);
		});
	});

	it('ignores the time of day', () => {
		expect(isSameWeek(dayjs('2024-01-01T23:59:59'), dayjs('2024-01-01T00:00:00'), 1)).toBe(true);
	});
});

/**
 * Dates are `YYYY-MM-DD` and read as their own calendar day, so the buckets do not move with the
 * host timezone. Run the suite with `TZ=America/Los_Angeles` and `TZ=Pacific/Auckland` to check.
 */
describe('getGroupedExpensesByDate', () => {
	const weekStartsOn = 0;

	it('groups a date by its stored calendar day', () => {
		const grouped = getGroupedExpensesByDate(
			[{ expenseDate: '2024-08-01' }],
			dayjs('2024-08-20'),
			weekStartsOn
		);

		expect(Object.keys(grouped)).toEqual([EXPENSE_GROUPS.EARLIER_THIS_MONTH]);
		expect(grouped[EXPENSE_GROUPS.LAST_MONTH]).toBeUndefined();
	});

	it('does not read a first-of-year date as the last day of the previous year', () => {
		const grouped = getGroupedExpensesByDate(
			[{ expenseDate: '2024-01-01' }],
			dayjs('2024-06-15'),
			weekStartsOn
		);

		expect(Object.keys(grouped)).toEqual([EXPENSE_GROUPS.EARLIER_THIS_YEAR]);
		expect(grouped[EXPENSE_GROUPS.LAST_YEAR]).toBeUndefined();
	});

	it('files an expense dated today under this week whatever the time of day', () => {
		for (const time of ['T00:00', 'T09:00', 'T23:59']) {
			const grouped = getGroupedExpensesByDate(
				[{ expenseDate: '2024-08-20' }],
				dayjs(`2024-08-20${time}`),
				weekStartsOn
			);

			expect(Object.keys(grouped)).toEqual([EXPENSE_GROUPS.THIS_WEEK]);
		}
	});

	it('does not move the stored day forwards', () => {
		const grouped = getGroupedExpensesByDate(
			[{ expenseDate: '2024-08-31' }],
			dayjs('2024-09-10'),
			weekStartsOn
		);

		expect(Object.keys(grouped)).toEqual([EXPENSE_GROUPS.LAST_MONTH]);
	});

	it('accumulates several expenses into the same bucket, keeping their order', () => {
		const expenses = [
			{ id: 'first', expenseDate: '2024-08-05' },
			{ id: 'second', expenseDate: '2024-08-12' },
			{ id: 'other', expenseDate: '2024-07-15' }
		];

		const grouped = getGroupedExpensesByDate(expenses, dayjs('2024-08-20'), weekStartsOn);

		expect(Object.keys(grouped).sort()).toEqual([
			EXPENSE_GROUPS.EARLIER_THIS_MONTH,
			EXPENSE_GROUPS.LAST_MONTH
		]);
		expect(grouped[EXPENSE_GROUPS.EARLIER_THIS_MONTH]).toEqual([expenses[0], expenses[1]]);
		expect(grouped[EXPENSE_GROUPS.LAST_MONTH]).toEqual([expenses[2]]);
	});

	it('puts a future date under upcoming', () => {
		const grouped = getGroupedExpensesByDate(
			[{ expenseDate: '2024-08-21' }],
			dayjs('2024-08-20T23:00'),
			weekStartsOn
		);

		expect(Object.keys(grouped)).toEqual([EXPENSE_GROUPS.UPCOMING]);
	});
});

describe('getExpenseGroup', () => {
	const weekStartsOn = 0;

	it('places a future expense in upcoming', () => {
		expect(getExpenseGroup(dayjs('2024-09-01'), dayjs('2024-08-20'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.UPCOMING
		);
	});

	it('places an expense in the current month in earlierThisMonth', () => {
		expect(getExpenseGroup(dayjs('2024-08-05'), dayjs('2024-08-20'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.EARLIER_THIS_MONTH
		);
	});

	it('places an expense in the previous month in lastMonth', () => {
		expect(getExpenseGroup(dayjs('2024-07-15'), dayjs('2024-08-20'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.LAST_MONTH
		);
	});

	it('places an expense earlier in the year in earlierThisYear', () => {
		expect(getExpenseGroup(dayjs('2024-03-15'), dayjs('2024-08-20'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.EARLIER_THIS_YEAR
		);
	});

	it('places an expense in the previous year in lastYear', () => {
		expect(getExpenseGroup(dayjs('2023-08-15'), dayjs('2024-08-20'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.LAST_YEAR
		);
	});

	it('places an older expense in older', () => {
		expect(getExpenseGroup(dayjs('2022-08-15'), dayjs('2024-08-20'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.OLDER
		);
	});

	it('treats December as the month before January', () => {
		expect(getExpenseGroup(dayjs('2023-12-20'), dayjs('2024-01-10'), weekStartsOn)).toBe(
			EXPENSE_GROUPS.LAST_MONTH
		);
	});

	// 2024-08-21 is a Wednesday, so the two first-day-of-week conventions put the
	// week boundary on different days around it.
	const wednesday = dayjs('2024-08-21');

	it('places an expense in the current week in thisWeek for a Monday-first locale', () => {
		expect(getExpenseGroup(dayjs('2024-08-19'), wednesday, 1)).toBe(EXPENSE_GROUPS.THIS_WEEK);
	});

	it('places an expense in the current week in thisWeek for a Sunday-first locale', () => {
		expect(getExpenseGroup(dayjs('2024-08-18'), wednesday, 0)).toBe(EXPENSE_GROUPS.THIS_WEEK);
	});

	it('resolves the week check before the same-month check', () => {
		// 2024-08-18 is a Sunday: still in the current week when the week starts on Sunday, but a
		// week earlier once it starts on Monday.
		expect(getExpenseGroup(dayjs('2024-08-18'), wednesday, 0)).toBe(EXPENSE_GROUPS.THIS_WEEK);
		expect(getExpenseGroup(dayjs('2024-08-18'), wednesday, 1)).toBe(
			EXPENSE_GROUPS.EARLIER_THIS_MONTH
		);
	});
});
