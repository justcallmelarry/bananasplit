import type { Currency } from './currency.js';
import { amountAsDecimal, amountAsMinorUnits } from './money.js';

/**
 * Conversion rates are always expressed as "1 original currency = `rate` group currency"
 * (the original currency is the base).
 */
function isUsableRate(rate: number) {
	return Number.isFinite(rate) && rate > 0;
}

/**
 * Converts an amount in the expense's original currency into the group currency: the user enters
 * what they spent abroad and the group-currency amount follows.
 *
 * @returns the converted major-unit amount as a string with the group currency's decimal digits,
 * or `null` if the inputs cannot produce a meaningful result.
 */
export function convertToGroupCurrency(
	originalAmount: number,
	rate: number,
	groupCurrency: Currency
): string | null {
	if (!Number.isFinite(originalAmount) || !isUsableRate(rate)) return null;
	const converted = originalAmount * rate;
	if (!Number.isFinite(converted)) return null;
	return converted.toFixed(groupCurrency.decimal_digits);
}

/**
 * Converts a group-currency amount into the expense's original currency, for repayments: the
 * group amount is fixed by the balance being settled and the amount to transfer follows.
 *
 * The result is rounded to the original currency's digits, so converting back will not always
 * give the exact group amount. The group amount stays authoritative; the original amount is only
 * recorded for reference.
 */
export function convertToOriginalCurrency(
	groupAmount: number,
	rate: number,
	originalCurrency: Currency
): string | null {
	if (!Number.isFinite(groupAmount) || !isUsableRate(rate)) return null;
	const converted = groupAmount / rate;
	if (!Number.isFinite(converted)) return null;
	return converted.toFixed(originalCurrency.decimal_digits);
}

/**
 * The group-currency amount in minor units for an amount typed in another currency (both in minor
 * units), or null when the inputs cannot produce one.
 */
export function convertMinorToGroup(
	originalMinor: number,
	rate: number,
	originalCurrency: Currency,
	groupCurrency: Currency
): number | null {
	const converted = convertToGroupCurrency(
		amountAsDecimal(originalMinor, originalCurrency),
		rate,
		groupCurrency
	);
	return converted === null ? null : amountAsMinorUnits(Number(converted), groupCurrency);
}

/**
 * The amount to transfer in another currency, in its minor units, for a group-currency amount that
 * is fixed (a repayment). Null when the inputs cannot produce one.
 */
export function convertMinorToOriginal(
	groupMinor: number,
	rate: number,
	originalCurrency: Currency,
	groupCurrency: Currency
): number | null {
	const converted = convertToOriginalCurrency(
		amountAsDecimal(groupMinor, groupCurrency),
		rate,
		originalCurrency
	);
	return converted === null ? null : amountAsMinorUnits(Number(converted), originalCurrency);
}
