import { getCurrency } from './currency.js';
import {
	DATE_LONGS,
	DATE_SHORTS,
	formatLongDate,
	formatShortDate,
	type DateLong,
	type DateShort
} from './format.js';
import { formatMoney, localePatternSample, numberingSystemOf, type MoneyDisplay } from './money.js';

export const FORMAT_PREFS_KEY = 'bananasplit:format-prefs';

/** Same shape the `users.format_locale` field accepts. */
const LOCALE_PATTERN = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

export type FormatChoice = {
	/** `''` is Auto: the browser's regional locale. */
	formatLocale: string;
	display: MoneyDisplay;
	dateShort: DateShort;
	dateLong: DateLong;
};

/**
 * A change that has not reached the account yet. `userId` is who was signed in when it was made;
 * null when nobody was.
 */
export type PendingChange = { userId: string | null };

export type StoredPrefs = FormatChoice & { pending: PendingChange | null };

export const DEFAULT_CHOICE: FormatChoice = {
	formatLocale: '',
	display: 'symbol',
	dateShort: 'iso',
	dateLong: 'iso'
};

/** Common regional formats offered in the settings; anything else already stored is added to it. */
export const FORMAT_LOCALES = [
	'en-US',
	'en-GB',
	'en-CA',
	'en-AU',
	'en-IE',
	'en-IN',
	'fi-FI',
	'sv-SE',
	'nb-NO',
	'da-DK',
	'is-IS',
	'et-EE',
	'lv-LV',
	'lt-LT',
	'de-DE',
	'de-AT',
	'de-CH',
	'fr-FR',
	'fr-CA',
	'fr-CH',
	'nl-NL',
	'nl-BE',
	'es-ES',
	'es-MX',
	'it-IT',
	'pt-PT',
	'pt-BR',
	'pl-PL',
	'cs-CZ',
	'hu-HU',
	'ro-RO',
	'el-GR',
	'tr-TR',
	'ru-RU',
	'uk-UA',
	'he-IL',
	'ar-EG',
	'hi-IN',
	'id-ID',
	'ja-JP',
	'ko-KR',
	'zh-CN',
	'zh-TW'
] as const;

export function isValidFormatLocale(tag: string): boolean {
	if (!LOCALE_PATTERN.test(tag) || tag.length > 35) return false;
	try {
		return Intl.DateTimeFormat.supportedLocalesOf(tag).length > 0;
	} catch {
		return false;
	}
}

function regionOf(tag: string): string | undefined {
	try {
		return new Intl.Locale(tag).region;
	} catch {
		return undefined;
	}
}

const RIGHT_TO_LEFT = new Set(['ar', 'he', 'fa', 'ur']);

/**
 * ICU has no number or currency patterns of its own for many English-with-a-region locales
 * (`en-FI` writes `€12.30` like `en`). When that is so and the region's own language is another
 * one written with Latin digits and left to right, the region's locale stands in (`fi-FI`:
 * `12,30 €`), since that is what the user of an English browser in Finland expects.
 */
function withRegionalPatterns(tag: string): string {
	try {
		const { language, region } = new Intl.Locale(tag);
		if (!region) return tag;
		const native = new Intl.Locale(`und-${region}`).maximize().language;
		if (native === language || RIGHT_TO_LEFT.has(native)) return tag;
		if (localePatternSample(tag) !== localePatternSample(language)) return tag;
		const candidate = `${native}-${region}`;
		return numberingSystemOf(candidate) === 'latn' ? candidate : tag;
	} catch {
		return tag;
	}
}

/**
 * What Auto means: the first of the browser's languages that names a region (`en-GB`, `sv-SE`),
 * so an English interface still gets the regional patterns, with `withRegionalPatterns` filling
 * in where ICU has none. Without any region the first language stands in, and without languages
 * `undefined` leaves it to the engine.
 */
export function autoFormatLocale(languages: readonly string[] | undefined): string | undefined {
	const valid = (languages ?? []).filter((tag) => isValidFormatLocale(tag));
	const tag = valid.find((t) => regionOf(t)) ?? valid[0];
	return tag === undefined ? undefined : withRegionalPatterns(tag);
}

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback = allowed[0]): T =>
	allowed.find((option) => option === value) ?? fallback;

export function parseStoredPrefs(raw: string | null): StoredPrefs {
	const empty: StoredPrefs = { ...DEFAULT_CHOICE, pending: null };
	if (!raw) return empty;
	try {
		const value = JSON.parse(raw) as Partial<StoredPrefs> | null;
		if (!value || typeof value !== 'object') return empty;
		const formatLocale =
			typeof value.formatLocale === 'string' &&
			(value.formatLocale === '' || isValidFormatLocale(value.formatLocale))
				? value.formatLocale
				: '';
		const pending =
			value.pending && typeof value.pending === 'object'
				? {
						userId: typeof value.pending.userId === 'string' ? value.pending.userId : null
					}
				: null;
		return {
			formatLocale,
			display: value.display === 'code' ? 'code' : 'symbol',
			dateShort: oneOf(DATE_SHORTS, value.dateShort, DEFAULT_CHOICE.dateShort),
			dateLong: oneOf(DATE_LONGS, value.dateLong, DEFAULT_CHOICE.dateLong),
			pending
		};
	} catch {
		return empty;
	}
}

export const sameChoice = (a: FormatChoice, b: FormatChoice) =>
	a.formatLocale === b.formatLocale &&
	a.display === b.display &&
	a.dateShort === b.dateShort &&
	a.dateLong === b.dateLong;

/** The account's values, as the signed-in user record carries them. */
export type UserFormatFields = {
	format_locale?: string;
	currency_display?: string;
	date_short?: string;
	date_long?: string;
};

export function choiceOfUser(user: UserFormatFields): FormatChoice {
	return {
		formatLocale: user.format_locale ?? '',
		display: user.currency_display === 'code' ? 'code' : 'symbol',
		dateShort: oneOf(DATE_SHORTS, user.date_short ?? ''),
		dateLong: oneOf(DATE_LONGS, user.date_long ?? '')
	};
}

/**
 * What to use and whether to send it to the account once a user is signed in. A change made while
 * this user was signed in always goes up. One made signed out goes up only when the account has
 * no choice of its own, so the signed-in value wins a conflict. Otherwise the account's values
 * replace the stored ones.
 */
export function reconcile(
	stored: StoredPrefs,
	user: { id: string } & UserFormatFields
): { choice: FormatChoice; push: boolean; keepPending: boolean } {
	const account = choiceOfUser(user);
	const { pending } = stored;
	if (pending) {
		const mine = pending.userId === user.id;
		// Accounts from before ISO became the default have regional dates when untouched.
		const accountIsDefault =
			sameChoice(account, DEFAULT_CHOICE) ||
			sameChoice(account, { ...DEFAULT_CHOICE, dateShort: '', dateLong: '' });
		if (mine || (pending.userId === null && accountIsDefault)) {
			const { pending: _, ...choice } = stored;
			const push = !sameChoice(choice, account);
			return { choice, push, keepPending: push };
		}
	}
	return { choice: account, push: false, keepPending: false };
}

/** The settings' preview lines: an amount and dates as the chosen format writes them. */
export function formatPreview(choice: FormatChoice, fallbackLocale: string | undefined) {
	const formatLocale = choice.formatLocale || fallbackLocale;
	const dates = { formatLocale, dateShort: choice.dateShort, dateLong: choice.dateLong };
	return {
		money: formatMoney(123456789, getCurrency('EUR'), { formatLocale, display: choice.display }),
		shortDate: formatShortDate('2026-03-12', dates),
		longDate: formatLongDate('2026-03-12', dates)
	};
}

/** A regional format's name in `uiLocale`, e.g. "Finnish (Finland)". */
export function formatLocaleLabel(tag: string, uiLocale = 'en'): string {
	try {
		return new Intl.DisplayNames([uiLocale], { type: 'language' }).of(tag) ?? tag;
	} catch {
		return tag;
	}
}
