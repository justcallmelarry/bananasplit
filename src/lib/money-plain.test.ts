import { describe, expect, it } from 'vitest';
import { getCurrency, supportedCurrencyCodes } from './currency.js';
import { FORMAT_LOCALES } from './format-prefs.js';
import { formatMoney } from './money.js';
import { formatMoneyPlain, moneyLocaleData, resolveFormatLocale } from './money-plain.js';

const data = moneyLocaleData(FORMAT_LOCALES, supportedCurrencyCodes);
const AMOUNTS = [0, 5, 99, 1234, 333500, 123456789, 100000000000, -1, -250075];

describe('formatMoneyPlain', () => {
	it.each(FORMAT_LOCALES)('writes every currency as formatMoney does in %s', (locale) => {
		for (const code of supportedCurrencyCodes) {
			const currency = getCurrency(code);
			for (const display of ['symbol', 'code'] as const) {
				for (const amount of AMOUNTS) {
					expect(formatMoneyPlain(data, amount, currency, locale, display)).toBe(
						formatMoney(amount, currency, { formatLocale: locale, display })
					);
				}
			}
		}
	});

	it.each(FORMAT_LOCALES)('writes a custom currency as formatMoney does in %s', (locale) => {
		const currency = { ...getCurrency(''), symbol: 'Skr' };
		for (const display of ['symbol', 'code'] as const) {
			for (const amount of AMOUNTS) {
				expect(formatMoneyPlain(data, amount, currency, locale, display)).toBe(
					formatMoney(amount, currency, { formatLocale: locale, display })
				);
			}
		}
	});

	it('writes Swedish kronor the Swedish way', () => {
		expect(formatMoneyPlain(data, 333500, getCurrency('SEK'), 'sv-SE')).toBe(
			'3\u00a0335,00\u00a0kr'
		);
	});
});

describe('resolveFormatLocale', () => {
	it('takes the tag, then its language, then en-US', () => {
		expect(resolveFormatLocale(data, 'sv-SE')).toBe('sv-SE');
		expect(resolveFormatLocale(data, 'fr-ca')).toBe('fr-CA');
		expect(resolveFormatLocale(data, 'sv-FI')).toBe('sv-SE');
		expect(resolveFormatLocale(data, 'xx-YY')).toBe('en-US');
	});

	it('uses the fallback for Auto', () => {
		expect(resolveFormatLocale(data, '', 'fi')).toBe('fi-FI');
		expect(resolveFormatLocale(data, '', '')).toBe('en-US');
	});
});
