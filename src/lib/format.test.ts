import { describe, expect, it } from 'vitest';
import { dateOnlyToLocalDate, formatDateOnly, formatFileSize, normalizeString } from './format.js';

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
