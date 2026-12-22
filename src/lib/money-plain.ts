import type { Currency } from './currency.js';
import type { MoneyDisplay } from './money.js';

/**
 * Money formatting for the PocketBase hooks, whose JSVM has no `Intl`. `moneyLocaleData` captures
 * what `formatMoney` does in each regional format at build time (`npm run build:hooks` writes it
 * to hooks/lib/money-formats.js), and `formatMoneyPlain` replays it without `Intl`.
 */

/** A format with `¤` for the currency and `#` for the number, e.g. `#\u00a0¤`. */
type Template = string;

export type LocaleFormat = {
	/** Positive and negative templates by display. */
	symbol: [Template, Template];
	code: [Template, Template];
	decimal: string;
	group: string;
	/** Digits in the rightmost group, then in each group to its left. */
	sizes: [number, number];
	/** Integer digits needed before any grouping happens (2 in `es-ES`: `1234,00 €`). */
	minGroup: number;
	/** The ten digits when the locale does not use 0-9. */
	digits?: string;
};

/** A currency's symbol in a locale, with its own templates where they differ from the locale's. */
type SymbolEntry = string | [string, Template, Template];

export type MoneyLocaleData = {
	locales: Record<string, LocaleFormat>;
	/** By ISO code, then by locale, with `*` for the most common entry. */
	symbols: Record<string, Record<string, SymbolEntry>>;
};

/** The EUR templates stand in for custom currencies, as in `formatMoney`. */
const REFERENCE_CURRENCY = 'EUR';
export const FALLBACK_FORMAT_LOCALE = 'en-US';

const NUMBER_PARTS = new Set(['integer', 'group', 'decimal', 'fraction']);

function templateOf(parts: Intl.NumberFormatPart[]): { template: Template; currency: string } {
	let template = '';
	let currency = '';
	for (const part of parts) {
		if (NUMBER_PARTS.has(part.type)) {
			if (!template.endsWith('#')) template += '#';
		} else if (part.type === 'currency') {
			template += '¤';
			currency = part.value;
		} else {
			template += part.value;
		}
	}
	return { template, currency };
}

function currencyParts(locale: string, code: string, display: MoneyDisplay, value: number) {
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency: code,
		currencyDisplay: display
	}).formatToParts(value);
}

function localeFormat(locale: string): LocaleFormat {
	const templates = (display: MoneyDisplay): [Template, Template] => [
		templateOf(currencyParts(locale, REFERENCE_CURRENCY, display, 1234567.5)).template,
		templateOf(currencyParts(locale, REFERENCE_CURRENCY, display, -1234567.5)).template
	];
	const parts = currencyParts(locale, REFERENCE_CURRENCY, 'code', 1234567890.5);
	const groups = parts.filter((p) => p.type === 'integer').map((p) => p.value.length);
	const number = new Intl.NumberFormat(locale);
	const zero = number.format(0);
	const format: LocaleFormat = {
		symbol: templates('symbol'),
		code: templates('code'),
		decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
		group: parts.find((p) => p.type === 'group')?.value ?? '',
		sizes: [groups[groups.length - 1], groups[groups.length - 2] ?? groups[groups.length - 1]],
		minGroup: currencyParts(locale, REFERENCE_CURRENCY, 'code', 1234).some(
			(p) => p.type === 'group'
		)
			? 1
			: 2
	};
	if (zero !== '0') {
		format.digits = Array.from({ length: 10 }, (_, d) => number.format(d)).join('');
	}
	return format;
}

function symbolEntry(locale: string, code: string, base: LocaleFormat): SymbolEntry {
	const positive = templateOf(currencyParts(locale, code, 'symbol', 1234567.5));
	const negative = templateOf(currencyParts(locale, code, 'symbol', -1234567.5));
	if (positive.template === base.symbol[0] && negative.template === base.symbol[1]) {
		return positive.currency;
	}
	return [positive.currency, positive.template, negative.template];
}

/** What `formatMoneyPlain` needs for these locales and currencies. Needs `Intl`. */
export function moneyLocaleData(locales: readonly string[], codes: readonly string[]) {
	const data: MoneyLocaleData = { locales: {}, symbols: {} };
	for (const locale of locales) data.locales[locale] = localeFormat(locale);
	for (const code of codes) {
		const entries = locales.map((locale) => symbolEntry(locale, code, data.locales[locale]));
		const counts = new Map<string, number>();
		for (const entry of entries) {
			const key = JSON.stringify(entry);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
		const common = [...counts].sort((a, b) => b[1] - a[1])[0][0];
		const symbols: Record<string, SymbolEntry> = { '*': JSON.parse(common) };
		locales.forEach((locale, i) => {
			if (JSON.stringify(entries[i]) !== common) symbols[locale] = entries[i];
		});
		data.symbols[code] = symbols;
	}
	return data;
}

/**
 * The regional format to write in: the tag itself, else the first one of the same language, else
 * `en-US`. An empty tag (Auto, which only the browser can resolve) falls back to `fallback`.
 */
export function resolveFormatLocale(data: MoneyLocaleData, tag: string, fallback = ''): string {
	const wanted = (tag || fallback).toLowerCase();
	const language = wanted.split('-')[0];
	const known = Object.keys(data.locales);
	return (
		known.find((l) => l.toLowerCase() === wanted) ??
		known.find((l) => l.toLowerCase().split('-')[0] === language) ??
		FALLBACK_FORMAT_LOCALE
	);
}

function groupDigits(integer: string, format: LocaleFormat): string {
	if (!format.group || integer.length < format.sizes[0] + format.minGroup) return integer;
	const groups = [integer.slice(-format.sizes[0])];
	let rest = integer.slice(0, -format.sizes[0]);
	while (rest.length > format.sizes[1]) {
		groups.unshift(rest.slice(-format.sizes[1]));
		rest = rest.slice(0, -format.sizes[1]);
	}
	if (rest) groups.unshift(rest);
	return groups.join(format.group);
}

/**
 * Minor units as `formatMoney` writes them in `formatLocale` (resolved with `resolveFormatLocale`
 * first), for code without `Intl`.
 */
export function formatMoneyPlain(
	data: MoneyLocaleData,
	amount: number,
	currency: Pick<Currency, 'code' | 'symbol' | 'decimal_digits'>,
	formatLocale: string,
	display: MoneyDisplay = 'symbol'
): string {
	const format = data.locales[formatLocale] ?? data.locales[FALLBACK_FORMAT_LOCALE];
	const custom = currency.code === '';
	const negative = amount < 0;
	const index = negative ? 1 : 0;

	let symbol: string;
	let template: Template;
	if (!custom && display === 'code') {
		symbol = currency.code;
		template = format.code[index];
	} else {
		const symbols = data.symbols[custom ? REFERENCE_CURRENCY : currency.code];
		const entry = symbols ? (symbols[formatLocale] ?? symbols['*']) : currency.symbol;
		symbol = typeof entry === 'string' ? entry : entry[0];
		template = typeof entry === 'string' ? format.symbol[index] : entry[index + 1];
		if (custom) symbol = currency.symbol;
	}

	const digits = currency.decimal_digits;
	const text = String(Math.abs(amount)).padStart(digits + 1, '0');
	const integer = text.slice(0, text.length - digits);
	const fraction = digits > 0 ? format.decimal + text.slice(text.length - digits) : '';
	let number = groupDigits(integer, format) + fraction;
	if (format.digits) {
		const native = format.digits;
		number = number.replace(/[0-9]/g, (d) => native[Number(d)]);
	}
	return template.replace('#', () => number).replace('¤', () => symbol);
}
