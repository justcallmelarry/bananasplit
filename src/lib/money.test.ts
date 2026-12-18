import { describe, expect, it } from 'vitest';
import { getCurrency, getCurrencyFromGroup, type Currency } from './currency.js';
import {
	amountAsDecimal,
	amountAsMinorUnits,
	formatAmountAsDecimal,
	formatDecimalInput,
	formatMoney,
	formatRate,
	formatRateInput,
	parseRateInput,
	formatMoneyParts,
	getCurrencyAdornment,
	isMoneyExpression,
	minorToDecimalString,
	parseDecimalInput,
	parseMoneyInput
} from './money.js';

const USD = getCurrency('USD');
const EUR = getCurrency('EUR');
const JPY = getCurrency('JPY');
const KWD = getCurrency('KWD');
const custom = (symbol: string) => getCurrencyFromGroup({ currency: symbol, currency_code: '' });

const SPACE_LIKE = /^[\s  ]+$/;
const MINUS_LIKE = /^[-−]$/;

describe('formatMoney: ported from Spliit formatCurrency', () => {
	const currency: Currency = {
		name: 'Test',
		symbol_native: '',
		symbol: 'CUR',
		code: '',
		name_plural: '',
		rounding: 0,
		decimal_digits: 2
	};
	const nbsp = '\xa0';
	const variations = [
		{ amount: 1.23, locale: 'en-US', result: `${currency.symbol}1.23` },
		{ amount: 1, locale: 'en-US', result: `${currency.symbol}1.00` },
		{ amount: 10000, locale: 'en-US', result: `${currency.symbol}10,000.00` },
		{ amount: 1.23, locale: 'de-DE', result: `1,23${nbsp}${currency.symbol}` },
		{ amount: 1, locale: 'de-DE', result: `1,00${nbsp}${currency.symbol}` },
		{ amount: 10000, locale: 'de-DE', result: `10.000,00${nbsp}${currency.symbol}` }
	];

	for (const v of variations) {
		it(`formats ${v.amount} in ${v.locale}`, () => {
			const minor = amountAsMinorUnits(v.amount, currency);
			expect(formatMoney(minor, currency, { formatLocale: v.locale })).toBe(v.result);
		});
	}
});

describe('formatMoney: symbol position follows the format locale', () => {
	type Case = {
		locale: string;
		currency: Currency;
		position: 'prefix' | 'suffix';
		decimal: string | null;
		group: RegExp;
	};
	const cases: Case[] = [
		{ locale: 'en-US', currency: USD, position: 'prefix', decimal: '.', group: /^,$/ },
		{
			locale: 'en-GB',
			currency: getCurrency('GBP'),
			position: 'prefix',
			decimal: '.',
			group: /^,$/
		},
		{ locale: 'fi-FI', currency: EUR, position: 'suffix', decimal: ',', group: SPACE_LIKE },
		{ locale: 'de-DE', currency: EUR, position: 'suffix', decimal: ',', group: /^\.$/ },
		{ locale: 'fr-FR', currency: EUR, position: 'suffix', decimal: ',', group: SPACE_LIKE },
		{
			locale: 'sv-SE',
			currency: getCurrency('SEK'),
			position: 'suffix',
			decimal: ',',
			group: SPACE_LIKE
		},
		{ locale: 'nl-NL', currency: EUR, position: 'prefix', decimal: ',', group: /^\.$/ },
		{
			locale: 'pt-BR',
			currency: getCurrency('BRL'),
			position: 'prefix',
			decimal: ',',
			group: /^\.$/
		},
		{
			locale: 'de-CH',
			currency: getCurrency('CHF'),
			position: 'prefix',
			decimal: '.',
			group: /^[’']$/
		},
		{ locale: 'ja-JP', currency: JPY, position: 'prefix', decimal: null, group: /^,$/ },
		{ locale: 'en-US', currency: KWD, position: 'prefix', decimal: '.', group: /^,$/ },
		{
			locale: 'sv-SE',
			currency: custom('kr'),
			position: 'suffix',
			decimal: ',',
			group: SPACE_LIKE
		},
		{ locale: 'en-US', currency: custom('kr'), position: 'prefix', decimal: '.', group: /^,$/ }
	];

	for (const c of cases) {
		it(`${c.locale} ${c.currency.code || `custom ${c.currency.symbol}`}`, () => {
			const amount =
				1234567 * 10 ** c.currency.decimal_digits + (c.currency.decimal_digits ? 1 : 0);
			const parts = formatMoneyParts(amount, c.currency, { formatLocale: c.locale });
			const types = parts.map((p) => p.type).filter((t) => t !== 'literal');
			const currencyAt = types.indexOf('currency');
			const integerAt = types.indexOf('integer');
			expect(currencyAt < integerAt ? 'prefix' : 'suffix').toBe(c.position);
			expect(parts.find((p) => p.type === 'decimal')?.value ?? null).toBe(c.decimal);
			const fraction = parts.find((p) => p.type === 'fraction')?.value ?? '';
			expect(fraction.length).toBe(c.currency.decimal_digits);
			for (const g of parts.filter((p) => p.type === 'group')) expect(g.value).toMatch(c.group);
			if (c.currency.code === '') {
				expect(parts.find((p) => p.type === 'currency')?.value).toBe(c.currency.symbol);
			}
		});
	}

	it('changes placement with the format locale only', () => {
		const sek = getCurrency('SEK', 'en-US');
		const en = formatMoneyParts(1000, sek, { formatLocale: 'en-US' });
		const sv = formatMoneyParts(1000, sek, { formatLocale: 'sv-SE' });
		expect(en.findIndex((p) => p.type === 'currency')).toBeLessThan(
			en.findIndex((p) => p.type === 'integer')
		);
		expect(sv.findIndex((p) => p.type === 'currency')).toBeGreaterThan(
			sv.findIndex((p) => p.type === 'integer')
		);
	});

	it('uses the locale minus sign for negative amounts', () => {
		const parts = formatMoneyParts(-1230, EUR, { formatLocale: 'fi-FI' });
		expect(parts[0].type).toBe('minusSign');
		expect(parts[0].value).toMatch(MINUS_LIKE);
		expect(parts.map((p) => p.value).join('')).toContain('12,30');
	});

	it('shows the ISO code when display is code', () => {
		const parts = formatMoneyParts(1230, EUR, { formatLocale: 'en-US', display: 'code' });
		expect(parts.find((p) => p.type === 'currency')?.value).toBe('EUR');
	});

	it('formats amounts beyond float precision of the major-unit value exactly', () => {
		const text = formatMoney(9007199254740991, USD, { formatLocale: 'en-US' });
		expect(text).toBe('$90,071,992,547,409.91');
	});

	it('rejects non-integer minor units', () => {
		expect(() => formatMoney(1.5, USD)).toThrow(RangeError);
	});
});

describe('getCurrencyAdornment', () => {
	it('is a prefix without spacing in en-US', () => {
		expect(getCurrencyAdornment(USD, { formatLocale: 'en-US' })).toEqual({
			position: 'prefix',
			text: '$',
			spacer: ''
		});
	});

	it('is a suffix with locale spacing in fi-FI', () => {
		const a = getCurrencyAdornment(EUR, { formatLocale: 'fi-FI' });
		expect(a.position).toBe('suffix');
		expect(a.text).toBe('€');
		expect(a.spacer).toMatch(SPACE_LIKE);
	});

	it('uses the custom symbol', () => {
		expect(getCurrencyAdornment(custom('kr'), { formatLocale: 'sv-SE' })).toMatchObject({
			position: 'suffix',
			text: 'kr'
		});
	});
});

describe('minor/major conversion', () => {
	it('converts minor units to exact decimal strings', () => {
		expect(minorToDecimalString(150, 2)).toBe('1.50');
		expect(minorToDecimalString(-5, 2)).toBe('-0.05');
		expect(minorToDecimalString(0, 2)).toBe('0.00');
		expect(minorToDecimalString(1000, 0)).toBe('1000');
		expect(minorToDecimalString(1234, 3)).toBe('1.234');
		expect(formatAmountAsDecimal(150, EUR)).toBe('1.50');
		expect(formatAmountAsDecimal(1000, JPY)).toBe('1000');
	});

	it('converts major to minor units without float drift', () => {
		expect(Math.round(1.005 * 100)).toBe(100);
		expect(amountAsMinorUnits(1.005, USD)).toBe(101);
		expect(amountAsMinorUnits(-1.005, USD)).toBe(-101);
		expect(amountAsMinorUnits(1.23, USD)).toBe(123);
		expect(amountAsMinorUnits(0.1 + 0.2, USD)).toBe(30);
		expect(amountAsMinorUnits(19.99, USD)).toBe(1999);
		expect(amountAsMinorUnits(1000, JPY)).toBe(1000);
		expect(amountAsMinorUnits(1.2345, KWD)).toBe(1235);
		expect(amountAsMinorUnits(1e-7, USD)).toBe(0);
		expect(() => amountAsMinorUnits(NaN, USD)).toThrow(RangeError);
	});

	it('converts minor units to major units', () => {
		expect(amountAsDecimal(150, EUR)).toBe(1.5);
		expect(amountAsDecimal(1000, JPY)).toBe(1000);
		expect(amountAsDecimal(156.12, EUR, true)).toBe(1.56);
	});

	it('round-trips every cent value up to 100.00', () => {
		for (let minor = -10000; minor <= 10000; minor++) {
			expect(amountAsMinorUnits(amountAsDecimal(minor, USD), USD)).toBe(minor);
		}
	});
});

describe('parseMoneyInput', () => {
	const ok = (amount: number) => ({ ok: true, amount });
	const err = (error: string) => ({ ok: false, error });

	it.each([
		['12', 'en-US', 1200],
		['12.3', 'en-US', 1230],
		['12,3', 'en-US', 1230],
		['1,005', 'en-US', 100500],
		['1,234.5', 'en-US', 123450],
		['1.234,5', 'en-US', 123450],
		['1,234,567.89', 'en-US', 123456789],
		['1.005', 'de-DE', 100500],
		['1,5', 'de-DE', 150],
		['1.234,56', 'de-DE', 123456],
		['1 234,56', 'fi-FI', 123456],
		['1 234,56', 'fi-FI', 123456],
		['1 234,56', 'fr-FR', 123456],
		['1’234.56', 'de-CH', 123456],
		["1'234.56", 'de-CH', 123456],
		['.5', 'en-US', 50],
		['5.', 'en-US', 500],
		['0', 'en-US', 0],
		['-12.30', 'en-US', -1230],
		['−12,30', 'fi-FI', -1230],
		['12,30-', 'de-DE', -1230],
		['+7', 'en-US', 700],
		['$12.30', 'en-US', 1230],
		['12,30 €', 'fi-FI', 1230],
		['-SEK 12,345.67', 'en-US', -1234567]
	])('parses %j in %s', (text, locale, amount) => {
		const currency = text.includes('SEK') ? getCurrency('SEK') : text.includes('€') ? EUR : USD;
		expect(parseMoneyInput(text, currency, { formatLocale: locale })).toEqual(ok(amount));
	});

	it('round-trips formatted output', () => {
		for (const locale of ['en-US', 'fi-FI', 'sv-SE', 'de-DE', 'fr-FR', 'de-CH', 'nl-NL']) {
			for (const currency of [EUR, USD, getCurrency('SEK'), custom('kr')]) {
				for (const amount of [0, 5, -5, 123456, -987654321]) {
					const text = formatMoney(amount, currency, { formatLocale: locale });
					expect(parseMoneyInput(text, currency, { formatLocale: locale }), text).toEqual(
						ok(amount)
					);
				}
			}
		}
	});

	it.each([
		['', 'empty'],
		['   ', 'empty'],
		['abc', 'invalid'],
		['1e5', 'invalid'],
		['1.2.3', 'invalid'],
		['1,2.5', 'invalid'],
		['--1', 'invalid'],
		['.', 'invalid'],
		['1.005', 'too-precise'],
		['1.5', 'too-precise', JPY],
		['99999999999999999999', 'too-large']
	])('rejects %j as %s', (text, error, currency = USD) => {
		expect(parseMoneyInput(text, currency as Currency, { formatLocale: 'en-US' })).toEqual(
			err(error)
		);
	});

	it('treats a single separator by locale and digits', () => {
		expect(parseMoneyInput('1,234', USD, { formatLocale: 'en-US' })).toEqual(ok(123400));
		expect(parseMoneyInput('1,234', USD, { formatLocale: 'de-DE' })).toEqual(err('too-precise'));
		expect(parseMoneyInput('1,234', KWD, { formatLocale: 'de-DE' })).toEqual(ok(1234));
		expect(parseMoneyInput('1.234', USD, { formatLocale: 'fi-FI' })).toEqual(err('too-precise'));
	});
});

describe('parseMoneyInput, arithmetic', () => {
	const parse = (text: string, locale = 'en-US', currency: Currency = USD) =>
		parseMoneyInput(text, currency, { formatLocale: locale });

	it.each([
		['12.50+3.20', 1570],
		['3*4.99', 1497],
		['1+2*3', 700],
		['(1+2)*3', 900],
		['10-2-3', 500],
		['12/2/3', 200],
		['2*3/4', 150],
		['10/4*2', 500],
		['-5+3', -200],
		['5*-2', -1000],
		['5--3', 800],
		['1++2', 300],
		['((2))', 200],
		['0.1+0.2', 30],
		['$12 + $3', 1500],
		['1,234+1', 123500],
		['10 × 2 ÷ 4', 500],
		['10 − 4', 600]
	])('%j is %d', (text, amount) => {
		expect(parse(text)).toEqual({ ok: true, amount });
	});

	it('reads operands with the format locale', () => {
		expect(parse('12,50+3', 'de-DE', EUR)).toEqual({ ok: true, amount: 1550 });
		expect(parse('1.234,5*2', 'de-DE', EUR)).toEqual({ ok: true, amount: 246900 });
		expect(parse('1 234,56 € + 1 €', 'fi-FI', EUR)).toEqual({ ok: true, amount: 123556 });
	});

	it('rounds the result once, half away from zero', () => {
		expect(parse('10/3')).toEqual({ ok: true, amount: 333 });
		expect(parse('20/3')).toEqual({ ok: true, amount: 667 });
		expect(parse('-20/3')).toEqual({ ok: true, amount: -667 });
		expect(parse('0.005+0')).toEqual({ ok: true, amount: 1 });
		expect(parse('1/3*3')).toEqual({ ok: true, amount: 100 });
		expect(parse('1.5*3', 'en-US', JPY)).toEqual({ ok: true, amount: 5 });
	});

	it.each([
		'1+',
		'*2',
		'(1+2',
		'1+2)',
		'()',
		'1/0',
		'1/(2-2)',
		'2(3)',
		'1+abc',
		'1.2.3+1',
		'--1+1',
		'5+3-',
		'1+'.repeat(60) + '1'
	])('rejects %j', (text) => {
		expect(parse(text)).toEqual({ ok: false, error: 'invalid' });
	});

	it('reports a result past the safe range as too large', () => {
		expect(parse('99999999999999*99999999999999')).toEqual({ ok: false, error: 'too-large' });
	});

	it('leaves a single signed amount to the plain parser', () => {
		for (const text of ['-12.30', '12,30-', '+7', '−5']) {
			expect(isMoneyExpression(text, USD), text).toBe(false);
		}
		expect(isMoneyExpression('12+3', USD)).toBe(true);
		expect(isMoneyExpression('(12)', USD)).toBe(true);
		expect(parse('--1')).toEqual({ ok: false, error: 'invalid' });
	});
});

describe('currency lookup', () => {
	it('localizes names but keeps Spliit data', () => {
		const eur = getCurrency('EUR', 'fi-FI');
		expect(eur).toMatchObject({ code: 'EUR', symbol: '€', decimal_digits: 2 });
		expect(eur.name.toLowerCase()).toContain('euro');
		expect(getCurrency('AMD').decimal_digits).toBe(0);
	});

	it('has the Mauritanian ouguiya with two minor units (bananasplit#165)', () => {
		const mru = getCurrency('MRU', 'en-US');
		expect(mru).toMatchObject({ code: 'MRU', name: 'Mauritanian Ouguiya', decimal_digits: 2 });
		expect(formatMoney(123450, mru, { formatLocale: 'en-US' })).toMatch(/^MRU\s1,234\.50$/);
		expect(formatMoney(123450, mru, { formatLocale: 'fr-FR' })).toMatch(/^1\s234,50\sMRU$/);
		expect(parseMoneyInput('1,234.50', mru, { formatLocale: 'en-US' })).toEqual({
			ok: true,
			amount: 123450
		});
	});

	it('falls back to a custom currency', () => {
		expect(getCurrency('XYZ')).toMatchObject({ code: '', name: 'Custom', decimal_digits: 2 });
		expect(getCurrency(null)).toMatchObject({ code: '' });
	});

	it('resolves a group currency', () => {
		expect(getCurrencyFromGroup({ currency: '€', currency_code: 'EUR' }).code).toBe('EUR');
		expect(getCurrencyFromGroup({ currency: 'kr', currency_code: '' })).toMatchObject({
			code: '',
			symbol: 'kr',
			decimal_digits: 2
		});
	});
});

describe('formatMoney, signed', () => {
	const eur = getCurrency('EUR');
	it('shows the sign of positive and negative amounts but not of zero', () => {
		expect(formatMoney(1234, eur, { formatLocale: 'en-US', signed: true })).toBe('+€12.34');
		expect(formatMoney(-1234, eur, { formatLocale: 'en-US', signed: true })).toBe('-€12.34');
		expect(formatMoney(0, eur, { formatLocale: 'en-US', signed: true })).toBe('€0.00');
	});
});

describe('formatMoney, rounded', () => {
	const eur = getCurrency('EUR');
	const jpy = getCurrency('JPY');
	const en = { formatLocale: 'en-US', rounded: true };

	it('shows whole units, rounding half away from zero on the exact decimal', () => {
		expect(formatMoney(1234, eur, en)).toBe('€12');
		expect(formatMoney(1250, eur, en)).toBe('€13');
		expect(formatMoney(-1250, eur, en)).toBe('-€13');
		expect(formatMoney(1249, eur, en)).toBe('€12');
	});

	it('follows the locale and the currency display', () => {
		expect(formatMoney(123456, eur, { formatLocale: 'de-DE', rounded: true })).toMatch(
			/^1\.235\s€$/
		);
		expect(formatMoney(1234, eur, { ...en, display: 'code' })).toBe('EUR\u00a012');
	});

	it('keeps custom symbols and zero-decimal currencies', () => {
		const custom = getCurrencyFromGroup({ currency: 'kr', currency_code: '' });
		expect(formatMoney(1234, custom, en)).toBe('kr12');
		expect(formatMoney(1234, jpy, en)).toBe('¥1,234');
	});

	it('does not show a minus sign for an amount that rounds to zero', () => {
		expect(formatMoney(-40, eur, en)).toBe('€0');
	});
});

describe('formatDecimalInput', () => {
	it('uses the locale decimal separator and no grouping', () => {
		expect(formatDecimalInput(123456, 2, { formatLocale: 'en-US' })).toBe('1234.56');
		expect(formatDecimalInput(123456, 2, { formatLocale: 'fi-FI' })).toBe('1234,56');
		expect(formatDecimalInput(-5, 2, { formatLocale: 'de-DE' })).toBe('-0,05');
		expect(formatDecimalInput(1500, 0, { formatLocale: 'fi-FI' })).toBe('1500');
	});

	it('trims trailing zeros on request', () => {
		expect(formatDecimalInput(150, 2, { formatLocale: 'en-US', trim: true })).toBe('1.5');
		expect(formatDecimalInput(100, 2, { formatLocale: 'en-US', trim: true })).toBe('1');
		expect(formatDecimalInput(3333, 2, { formatLocale: 'fi-FI', trim: true })).toBe('33,33');
		expect(formatDecimalInput(0, 2, { formatLocale: 'en-US', trim: true })).toBe('0');
	});

	it('reads back through parseDecimalInput', () => {
		for (const formatLocale of ['en-US', 'fi-FI', 'de-CH', 'fr-FR']) {
			for (const scaled of [0, 5, 150, 3333, 123456, -250]) {
				const text = formatDecimalInput(scaled, 2, { formatLocale });
				expect(parseDecimalInput(text, 2, { formatLocale }), `${formatLocale} ${text}`).toEqual({
					ok: true,
					amount: scaled
				});
			}
		}
	});
});

describe('rates', () => {
	it('parses a typed rate in the locale and keeps eight decimals', () => {
		expect(parseRateInput('0,0912', 'fi-FI')).toEqual({ ok: true, rate: 0.0912 });
		expect(parseRateInput('1.0834', 'en-US')).toEqual({ ok: true, rate: 1.0834 });
		expect(parseRateInput('0.00000012', 'en-US')).toEqual({ ok: true, rate: 1.2e-7 });
		expect(parseRateInput('', 'en-US')).toEqual({ ok: false, error: 'empty' });
		expect(parseRateInput('abc', 'en-US')).toEqual({ ok: false, error: 'invalid' });
	});

	it('writes a rate for its field without grouping or trailing zeros', () => {
		expect(formatRateInput(0.0912, 'fi-FI')).toBe('0,0912');
		expect(formatRateInput(1.5, 'en-US')).toBe('1.5');
		expect(formatRateInput(1234.5, 'en-US')).toBe('1234.5');
		expect(parseRateInput(formatRateInput(0.00072345, 'de-DE'), 'de-DE')).toEqual({
			ok: true,
			rate: 0.00072345
		});
	});

	it('writes a rate with up to six significant digits, the currency where the locale puts it', () => {
		const eur = getCurrency('EUR');
		expect(formatRate(0.0912, eur, { formatLocale: 'fi-FI' })).toBe('0,0912 €');
		expect(formatRate(0.09123456789, eur, { formatLocale: 'en-US' })).toBe('€0.0912346');
		expect(formatRate(1.5, eur, { formatLocale: 'en-US' })).toBe('€1.5');
		expect(formatRate(1.5, eur, { formatLocale: 'en-US', display: 'code' })).toBe('EUR 1.5');
	});
});
