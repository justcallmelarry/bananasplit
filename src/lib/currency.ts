import currencyData from './currency-data.json';

export type Currency = {
	name: string;
	symbol_native: string;
	symbol: string;
	/** ISO 4217 code, or '' for a custom currency (a group with only a symbol). */
	code: string;
	name_plural: string;
	rounding: number;
	decimal_digits: number;
};

type CurrencyCode = keyof typeof currencyData;

/** Spliit's supported currencies, in Spliit's order (en-US data from Spliit's currency-data.json). */
export const supportedCurrencyCodes = Object.keys(currencyData) as CurrencyCode[];

function customCurrency(name: string, symbol = ''): Currency {
	return {
		name,
		symbol_native: symbol,
		symbol,
		code: '',
		name_plural: name,
		rounding: 0,
		decimal_digits: 2
	};
}

function localizedName(code: string, uiLocale: string | undefined, fallback: string): string {
	if (!uiLocale) return fallback;
	try {
		return new Intl.DisplayNames([uiLocale], { type: 'currency' }).of(code) ?? fallback;
	} catch {
		return fallback;
	}
}

export function isSupportedCurrencyCode(code: string): code is CurrencyCode {
	return Object.hasOwn(currencyData, code);
}

/**
 * The currency for an ISO code, with its name in `uiLocale` when given. Unknown or empty codes
 * give a custom currency named `customChoice`.
 */
export function getCurrency(
	currencyCode: string | undefined | null,
	uiLocale?: string,
	customChoice = 'Custom'
): Currency {
	if (!currencyCode || !isSupportedCurrencyCode(currencyCode)) return customCurrency(customChoice);
	const data = currencyData[currencyCode];
	return { ...data, name: localizedName(currencyCode, uiLocale, data.name) };
}

/** All supported currencies, preceded by a custom entry when `customChoice` is given. */
export function defaultCurrencyList(uiLocale?: string, customChoice: string | null = null) {
	const list = supportedCurrencyCodes.map((code) => getCurrency(code, uiLocale));
	return customChoice ? [customCurrency(customChoice), ...list] : list;
}

/** A group's currency: its ISO code when set, otherwise a custom currency with its symbol. */
export function getCurrencyFromGroup(group: {
	currency: string;
	currency_code?: string | null;
}): Currency {
	if (!group.currency_code) return { ...customCurrency('Custom', group.currency), name_plural: '' };
	return getCurrency(group.currency_code);
}
