import { describe, expect, it } from 'vitest';
import { nextOccurrence } from './recurrence.js';

describe('nextOccurrence', () => {
	it('adds a day or a week across month and year ends', () => {
		expect(nextOccurrence('2026-12-31', 'DAILY')).toBe('2027-01-01');
		expect(nextOccurrence('2026-02-25', 'WEEKLY')).toBe('2026-03-04');
	});

	it('keeps the day of month, clamped to a shorter month', () => {
		expect(nextOccurrence('2026-01-15', 'MONTHLY')).toBe('2026-02-15');
		expect(nextOccurrence('2026-01-31', 'MONTHLY')).toBe('2026-02-28');
		expect(nextOccurrence('2028-01-31', 'MONTHLY')).toBe('2028-02-29');
		expect(nextOccurrence('2026-12-31', 'MONTHLY')).toBe('2027-01-31');
	});

	it('handles yearly, including 29 February', () => {
		expect(nextOccurrence('2026-06-10', 'YEARLY')).toBe('2027-06-10');
		expect(nextOccurrence('2028-02-29', 'YEARLY')).toBe('2029-02-28');
	});

	it('is null for a date that is not one', () => {
		expect(nextOccurrence('', 'DAILY')).toBeNull();
		expect(nextOccurrence('2026-02-30', 'DAILY')).toBeNull();
		expect(nextOccurrence('2026-13-01', 'DAILY')).toBeNull();
	});
});
