import { describe, expect, it } from 'vitest';
import { formatChartCurrency } from './chart-currency.js';
import { getCurrency, getCurrencyFromGroup } from './currency.js';
import { formatMoney } from './money.js';

const eur = getCurrency('EUR');

describe('formatChartCurrency', () => {
	it('formats exactly like formatMoney when amounts are not rounded', () => {
		const options = { formatLocale: 'de-DE', display: 'code' } as const;

		expect(
			formatChartCurrency({ amount: 123456, currency: eur, roundAmounts: false, ...options })
		).toBe(formatMoney(123456, eur, options));
	});

	it('shows whole units when rounding', () => {
		expect(
			formatChartCurrency({
				amount: 123456,
				currency: eur,
				formatLocale: 'en-US',
				roundAmounts: true
			})
		).toBe('€1,235');
	});

	it('keeps the symbol of a custom currency', () => {
		const custom = getCurrencyFromGroup({ currency: 'kr', currency_code: '' });

		expect(
			formatChartCurrency({
				amount: 1250,
				currency: custom,
				formatLocale: 'en-US',
				roundAmounts: true
			})
		).toBe('kr13');
	});
});
