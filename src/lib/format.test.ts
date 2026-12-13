import { describe, expect, it } from 'vitest';
import {
	dateOnlyToLocalDate,
	formatAgo,
	DATE_LONGS,
	DATE_SHORTS,
	formatDateOnly,
	formatLongDate,
	formatLongDateTime,
	formatShortDate,
	parseShortDate,
	shortDateOrder,
	type DateFormat,
	formatFileSize,
	normalizeString
} from './format.js';

describe('dateOnlyToLocalDate', () => {
	it('keeps the stored calendar day for a DATE column value', () => {
		const date = dateOnlyToLocalDate(new Date('2024-08-01T00:00:00.000Z'));

		expect(date.getFullYear()).toBe(2024);
		expect(date.getMonth()).toBe(7);
		expect(date.getDate()).toBe(1);
	});

	it('keeps the first of January in its own year', () => {
		const date = dateOnlyToLocalDate(new Date('2024-01-01T00:00:00.000Z'));

		expect(date.getFullYear()).toBe(2024);
		expect(date.getMonth()).toBe(0);
		expect(date.getDate()).toBe(1);
	});

	it('keeps the last day of a month on that same day', () => {
		const date = dateOnlyToLocalDate(new Date('2024-08-31T00:00:00.000Z'));

		expect(date.getMonth()).toBe(7);
		expect(date.getDate()).toBe(31);
	});

	it('reads YYYY-MM-DD strings as local calendar days', () => {
		const date = dateOnlyToLocalDate('2024-12-31');
		expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2024, 11, 31]);
		expect(() => dateOnlyToLocalDate('31.12.2024')).toThrow(RangeError);
	});
});

describe('formatDateOnly', () => {
	it('formats a DATE column value on its stored calendar day', () => {
		const formatted = formatDateOnly(new Date('2024-08-01T00:00:00.000Z'), 'en-US', {
			dateStyle: 'medium'
		});

		expect(formatted).toBe('Aug 1, 2024');
	});

	it('formats a YYYY-MM-DD string', () => {
		expect(formatDateOnly('2024-08-01', 'en-US', { dateStyle: 'medium' })).toBe('Aug 1, 2024');
	});
});

describe('formatFileSize', () => {
	it('uses binary units and the locale', () => {
		expect(formatFileSize(512, 'en-US')).toBe('512 B');
		expect(formatFileSize(1536, 'en-US')).toBe('1.5 kB');
		expect(formatFileSize(1536, 'de-DE')).toBe('1,5 kB');
		expect(formatFileSize(5 * 1024 ** 2, 'en-US')).toBe('5 MB');
	});
});

describe('normalizeString', () => {
	it('strips diacritics and lower-cases', () => {
		expect(normalizeString('áäåèéę')).toBe('aaaeee');
		expect(normalizeString('Crème Brûlée')).toBe('creme brulee');
	});
});

describe('formatAgo', () => {
	const now = Date.UTC(2026, 11, 10, 12);
	const minutes = (n: number) => now - n * 60_000;

	it('says now for the first minute, however the clock jitters', () => {
		expect(formatAgo(now - 5000, now, 'en')).toBe('now');
		expect(formatAgo(now + 5000, now, 'en')).toBe('now');
	});

	it('counts minutes, hours and days', () => {
		expect(formatAgo(minutes(5), now, 'en')).toBe('5 minutes ago');
		expect(formatAgo(minutes(59), now, 'en')).toBe('59 minutes ago');
		expect(formatAgo(minutes(60), now, 'en')).toBe('1 hour ago');
		expect(formatAgo(minutes(60 * 5), now, 'en')).toBe('5 hours ago');
		expect(formatAgo(minutes(60 * 24), now, 'en')).toBe('yesterday');
		expect(formatAgo(minutes(60 * 24 * 3), now, 'en')).toBe('3 days ago');
	});

	it('follows the locale', () => {
		expect(formatAgo(minutes(5), now, 'fi')).toContain('5');
		expect(formatAgo(minutes(5), now, 'fi')).not.toBe(formatAgo(minutes(5), now, 'en'));
	});
});

describe('formatAgo in another language', () => {
	it('is words, so it takes the language it is given', () => {
		const now = Date.UTC(2026, 11, 10, 12);
		expect(formatAgo(now - 5 * 60_000, now, 'fi')).toBe('5 minuuttia sitten');
		expect(formatAgo(now - 5 * 60_000, now, 'de')).toBe('vor 5 Minuten');
	});
});

describe('short and long dates', () => {
	const fmt = (over: Partial<DateFormat> = {}): DateFormat => ({
		formatLocale: 'en-US',
		dateShort: '',
		dateLong: '',
		...over
	});

	it('writes every short format', () => {
		const out = Object.fromEntries(
			DATE_SHORTS.map((dateShort) => [dateShort, formatShortDate('2026-03-02', fmt({ dateShort }))])
		);
		expect(out).toEqual({
			'': '3/2/2026',
			iso: '2026-03-02',
			dmy: '02/03/2026',
			mdy: '03/02/2026',
			'dmy-dot': '02.03.2026'
		});
	});

	it('follows the regional format when no short format is chosen', () => {
		expect(formatShortDate('2026-03-02', fmt({ formatLocale: 'fi-FI' }))).toBe('2.3.2026');
		expect(formatShortDate('2026-03-02', fmt({ formatLocale: undefined }))).toBe('3/2/2026');
	});

	it('writes every long format with the month as a word', () => {
		const out = Object.fromEntries(
			DATE_LONGS.map((dateLong) => [dateLong, formatLongDate('2026-03-02', fmt({ dateLong }))])
		);
		expect(out).toEqual({
			'': 'Mar 2, 2026',
			iso: '2026-03-02',
			dmy: '2 Mar 2026',
			mdy: 'Mar 2, 2026'
		});
	});

	it('names the month in the regional format', () => {
		expect(formatLongDate('2026-03-02', fmt({ formatLocale: 'de-DE', dateLong: 'dmy' }))).toBe(
			'2 Mär 2026'
		);
	});

	it('keeps a DATE column value on its calendar day', () => {
		const stored = new Date('2026-03-02T00:00:00.000Z');
		expect(formatShortDate(stored, fmt({ dateShort: 'iso' }))).toBe('2026-03-02');
	});

	it('adds the time of day to a long date', () => {
		const moment = new Date(2026, 2, 2, 14, 5);
		expect(formatLongDateTime(moment, fmt())).toMatch(/^Mar 2, 2026,? 2:05\sPM$/u);
		expect(formatLongDateTime(moment, fmt({ dateLong: 'iso' }))).toMatch(/^2026-03-02 2:05\sPM$/u);
	});

	it('knows the order of a regional short format', () => {
		expect(shortDateOrder(fmt())).toBe('mdy');
		expect(shortDateOrder(fmt({ formatLocale: 'fi-FI' }))).toBe('dmy');
		expect(shortDateOrder(fmt({ formatLocale: 'sv-SE' }))).toBe('ymd');
		expect(shortDateOrder(fmt({ dateShort: 'iso' }))).toBe('ymd');
		expect(shortDateOrder(fmt({ dateShort: 'dmy-dot' }))).toBe('dmy');
	});

	it('reads typed dates in the order of the format', () => {
		expect(parseShortDate('13/12/2026', fmt({ dateShort: 'dmy' }))).toBe('2026-12-13');
		expect(parseShortDate('12/13/2026', fmt({ dateShort: 'mdy' }))).toBe('2026-12-13');
		expect(parseShortDate('13.12.2026', fmt({ dateShort: 'dmy-dot' }))).toBe('2026-12-13');
		expect(parseShortDate('2.3.2026', fmt({ formatLocale: 'fi-FI' }))).toBe('2026-03-02');
		expect(parseShortDate(' 3/2/2026 ', fmt())).toBe('2026-03-02');
	});

	it('always reads a year first as year-month-day', () => {
		expect(parseShortDate('2026-12-13', fmt({ dateShort: 'dmy' }))).toBe('2026-12-13');
		expect(parseShortDate('2026/1/3', fmt({ dateShort: 'mdy' }))).toBe('2026-01-03');
	});

	it('refuses what is not a real date', () => {
		for (const text of [
			'',
			'tomorrow',
			'31/02/2026',
			'13/13/2026',
			'1/1/26',
			'2026-13-01',
			'1/2'
		]) {
			expect(parseShortDate(text, fmt({ dateShort: 'dmy' })), text).toBeNull();
		}
		expect(parseShortDate('13/12/2026', fmt({ dateShort: 'mdy' }))).toBeNull();
	});
});
