import { describe, expect, it } from 'vitest';
import { getCurrency } from './currency.js';
import { normalizeShare } from './shares.js';

const ctx = { currency: getCurrency('USD'), formatLocale: 'en-US' };
const shares = (mode: Parameters<typeof normalizeShare>[0], input: string | number) => {
	const r = normalizeShare(mode, input, ctx);
	return r.ok ? r.shares : r.error;
};

describe('normalizeShare', () => {
	it('gives every participant 100 when splitting evenly', () => {
		expect(shares('EVENLY', '3')).toBe(100);
		expect(shares('EVENLY', '')).toBe(100);
	});

	it('scales share counts and percentages by 100 with exact half-away rounding', () => {
		expect(shares('BY_SHARES', '1')).toBe(100);
		expect(shares('BY_SHARES', '1.005')).toBe(101);
		expect(shares('BY_SHARES', '0.333')).toBe(33);
		expect(shares('BY_PERCENTAGE', '12.5%')).toBe(1250);
		expect(shares('BY_PERCENTAGE', '33.335')).toBe(3334);
		expect(normalizeShare('BY_PERCENTAGE', '33,335', { ...ctx, formatLocale: 'de-DE' })).toEqual({
			ok: true,
			shares: 3334
		});
	});

	it('parses amounts exactly in the group currency', () => {
		expect(shares('BY_AMOUNT', '12.30')).toBe(1230);
		expect(shares('BY_AMOUNT', '12.305')).toBe('too-precise');
		expect(
			normalizeShare('BY_AMOUNT', '12,30 €', {
				currency: getCurrency('EUR'),
				formatLocale: 'fi-FI'
			})
		).toEqual({ ok: true, shares: 1230 });
	});

	it('reads amounts in the locale the form is shown in', () => {
		expect(
			normalizeShare('BY_AMOUNT', '1.234', { currency: getCurrency('USD'), formatLocale: 'de-DE' })
		).toEqual({ ok: true, shares: 123400 });
	});

	it('accepts a percent sign only for percentages', () => {
		expect(shares('BY_PERCENTAGE', '50%')).toBe(5000);
		expect(shares('BY_SHARES', '50%')).toBe('invalid');
		expect(shares('BY_AMOUNT', '50%')).toBe('invalid');
	});

	it('passes numbers through as normalized weights and treats blanks as 0', () => {
		expect(shares('BY_SHARES', 250)).toBe(250);
		expect(shares('BY_AMOUNT', 1.5)).toBe('invalid');
		expect(shares('BY_SHARES', '  ')).toBe(0);
		expect(shares('BY_SHARES', 'two')).toBe('invalid');
	});
});
