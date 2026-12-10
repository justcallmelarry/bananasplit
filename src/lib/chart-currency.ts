import type { Currency } from './currency.js';
import { formatMoney, type MoneyFormatOptions } from './money.js';

/** Chart labels: `roundAmounts` shows whole currency units. */
export function formatChartCurrency({
	amount,
	currency,
	roundAmounts,
	...options
}: {
	amount: number;
	currency: Currency;
	roundAmounts: boolean;
} & Pick<MoneyFormatOptions, 'formatLocale' | 'display'>): string {
	return formatMoney(amount, currency, { ...options, rounded: roundAmounts });
}
