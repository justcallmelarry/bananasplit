import { describe, expect, it } from 'vitest';
import {
	dateOnlyToLocalDate,
	formatAgo,
	formatDateOnly,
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
