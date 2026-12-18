/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
	anchorDayOf,
	mayOccur,
	nextOccurrence,
	nextRecurringDate,
	nextRecurringOnOrAfter,
	remainingOccurrences
} from './recurrence.js';

type Module = {
	nextRecurringDate: typeof nextRecurringDate;
	nextRecurringOnOrAfter: typeof nextRecurringOnOrAfter;
	mayOccur: typeof mayOccur;
};

// The PocketBase hooks run the CommonJS bundle, so every case runs against both.
const source = readFileSync(
	fileURLToPath(new URL('../../../hooks/lib/recurrence.js', import.meta.url)),
	'utf8'
);
const cjs = { exports: {} as Record<string, unknown> };
new Function('module', 'exports', source)(cjs, cjs.exports);
const bundle = cjs.exports as Module;
const implementations: [string, Module][] = [
	['source', { nextRecurringDate, nextRecurringOnOrAfter, mayOccur }],
	['hooks bundle', bundle]
];

describe.each(implementations)('nextRecurringDate (%s)', (_, impl) => {
	const next = impl.nextRecurringDate;

	it('adds a day or a week across month and year ends', () => {
		expect(next('DAILY', '2026-12-31')).toBe('2027-01-01');
		expect(next('WEEKLY', '2026-02-25')).toBe('2026-03-04');
		expect(next('DAILY', '2028-02-28')).toBe('2028-02-29');
	});

	it('keeps the day of month, clamped to a shorter month', () => {
		expect(next('MONTHLY', '2026-01-15')).toBe('2026-02-15');
		expect(next('MONTHLY', '2026-01-31')).toBe('2026-02-28');
		expect(next('MONTHLY', '2028-01-31')).toBe('2028-02-29');
		expect(next('MONTHLY', '2026-12-31')).toBe('2027-01-31');
	});

	it('returns to the anchor day after a short month', () => {
		expect(next('MONTHLY', '2026-02-28', 31)).toBe('2026-03-31');
		expect(next('MONTHLY', '2026-04-30', 31)).toBe('2026-05-31');
		expect(next('MONTHLY', '2026-02-28')).toBe('2026-03-28');
	});

	it('handles yearly, including 29 February', () => {
		expect(next('YEARLY', '2026-06-10')).toBe('2027-06-10');
		expect(next('YEARLY', '2028-02-29')).toBe('2029-02-28');
		expect(next('YEARLY', '2029-02-28', 29)).toBe('2030-02-28');
		expect(next('YEARLY', '2031-02-28', 29)).toBe('2032-02-29');
	});

	it('ignores an anchor that is not a day of month, and for daily and weekly rules', () => {
		expect(next('MONTHLY', '2026-01-10', 0)).toBe('2026-02-10');
		expect(next('MONTHLY', '2026-01-10', 40)).toBe('2026-02-10');
		expect(next('DAILY', '2026-01-10', 31)).toBe('2026-01-11');
		expect(next('WEEKLY', '2026-01-10', 31)).toBe('2026-01-17');
	});

	it('returns the date unchanged for NONE', () => {
		expect(next('NONE', '2026-05-05')).toBe('2026-05-05');
	});

	it('is null for a date that is not one', () => {
		expect(next('DAILY', '')).toBeNull();
		expect(next('DAILY', '2026-02-30')).toBeNull();
		expect(next('MONTHLY', '2026-13-01')).toBeNull();
	});
});

describe.each(implementations)('nextRecurringOnOrAfter (%s)', (_, impl) => {
	it('is the occurrence after the prior one when it is not in the past', () => {
		expect(impl.nextRecurringOnOrAfter('MONTHLY', '2026-12-01', 1, '2026-12-10')).toBe(
			'2027-01-01'
		);
		expect(impl.nextRecurringOnOrAfter('DAILY', '2026-12-10', 10, '2026-12-10')).toBe('2026-12-11');
	});

	it('skips the missed occurrences and keeps the anchor', () => {
		expect(impl.nextRecurringOnOrAfter('MONTHLY', '2026-01-31', 31, '2026-12-10')).toBe(
			'2026-12-31'
		);
		expect(impl.nextRecurringOnOrAfter('WEEKLY', '2026-11-01', 1, '2026-12-10')).toBe('2026-12-13');
	});

	it('counts today as on or after', () => {
		expect(impl.nextRecurringOnOrAfter('DAILY', '2026-12-08', 8, '2026-12-10')).toBe('2026-12-10');
	});

	it('is null for an unparseable date', () => {
		expect(impl.nextRecurringOnOrAfter('DAILY', 'x', 1, '2026-12-10')).toBeNull();
	});
});

describe('nextOccurrence', () => {
	it('anchors on the day of the given date', () => {
		expect(nextOccurrence('2026-01-31', 'MONTHLY')).toBe('2026-02-28');
		expect(nextOccurrence('2026-02-30', 'DAILY')).toBeNull();
	});
});

describe('anchorDayOf', () => {
	it('is the day of month or null', () => {
		expect(anchorDayOf('2026-03-31')).toBe(31);
		expect(anchorDayOf('2026-02-30')).toBeNull();
	});
});

describe.each(implementations)('mayOccur (%s)', (_, impl) => {
	it('lets a series without an end date go on', () => {
		expect(impl.mayOccur('', '2030-01-01')).toBe(true);
	});

	it('allows an occurrence on the end date and none after it', () => {
		expect(impl.mayOccur('2027-03-31', '2027-03-31')).toBe(true);
		expect(impl.mayOccur('2027-03-31', '2027-04-01')).toBe(false);
	});

	it('is false without a next date', () => {
		expect(impl.mayOccur('', null)).toBe(false);
		expect(impl.mayOccur('', '')).toBe(false);
	});
});

describe('remainingOccurrences', () => {
	it('counts up to the end date, which may hold the last one', () => {
		expect(remainingOccurrences('DAILY', '2027-01-01', undefined, '2027-01-04')).toEqual({
			count: 3,
			last: '2027-01-04'
		});
		expect(remainingOccurrences('MONTHLY', '2027-01-31', 31, '2027-04-30')).toEqual({
			count: 3,
			last: '2027-04-30'
		});
		expect(remainingOccurrences('WEEKLY', '2027-01-01', undefined, '2027-01-07')).toEqual({
			count: 0,
			last: null
		});
	});

	it('is null without an end date, or with one beyond the cap', () => {
		expect(remainingOccurrences('DAILY', '2027-01-01', undefined, '')).toBeNull();
		expect(remainingOccurrences('DAILY', '2027-01-01', undefined, '2099-01-01', 10)).toBeNull();
	});
});
