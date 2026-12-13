import { describe, expect, it } from 'vitest';
import { isCalendarDate } from './rules.js';

describe('isCalendarDate', () => {
	it('accepts real dates, leap days included', () => {
		expect(isCalendarDate('2026-12-13')).toBe(true);
		expect(isCalendarDate('2028-02-29')).toBe(true);
		expect(isCalendarDate('2026-01-31')).toBe(true);
	});

	it('refuses days that do not exist and text that is not a date', () => {
		for (const value of ['2026-02-31', '2027-02-29', '2026-04-31', '2026-13-01', '2026-00-10']) {
			expect(isCalendarDate(value), value).toBe(false);
		}
		for (const value of ['', '2026-1-1', '1.1.2026', '2026-12-13T00:00', ' 2026-12-13']) {
			expect(isCalendarDate(value), value).toBe(false);
		}
	});
});
