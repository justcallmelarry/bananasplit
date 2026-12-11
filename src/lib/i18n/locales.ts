import { match } from '@formatjs/intl-localematcher';

export type Direction = 'ltr' | 'rtl';

export type LocaleInfo = { code: string; name: string; dir: Direction };

/** The interface languages: Spliit's 38, each named in its own language. */
export const LOCALES: readonly LocaleInfo[] = [
	{ code: 'ar', name: 'العربية', dir: 'rtl' },
	{ code: 'be', name: 'Беларуская', dir: 'ltr' },
	{ code: 'br', name: 'Brezhoneg', dir: 'ltr' },
	{ code: 'ca', name: 'Català', dir: 'ltr' },
	{ code: 'cs-CZ', name: 'Čeština', dir: 'ltr' },
	{ code: 'de-DE', name: 'Deutsch', dir: 'ltr' },
	{ code: 'el', name: 'Ελληνικά', dir: 'ltr' },
	{ code: 'en-US', name: 'English', dir: 'ltr' },
	{ code: 'es', name: 'Español', dir: 'ltr' },
	{ code: 'et', name: 'Eesti', dir: 'ltr' },
	{ code: 'eu', name: 'Euskara', dir: 'ltr' },
	{ code: 'fa', name: 'فارسی', dir: 'rtl' },
	{ code: 'fi', name: 'Suomi', dir: 'ltr' },
	{ code: 'fr-FR', name: 'Français', dir: 'ltr' },
	{ code: 'gl', name: 'Galego', dir: 'ltr' },
	{ code: 'he', name: 'עברית', dir: 'rtl' },
	{ code: 'hu', name: 'Magyar', dir: 'ltr' },
	{ code: 'id', name: 'Bahasa Indonesia', dir: 'ltr' },
	{ code: 'it-IT', name: 'Italiano', dir: 'ltr' },
	{ code: 'ja-JP', name: '日本語', dir: 'ltr' },
	{ code: 'ko', name: '한국어', dir: 'ltr' },
	{ code: 'lt', name: 'Lietuvių', dir: 'ltr' },
	{ code: 'ml', name: 'മലയാളം', dir: 'ltr' },
	{ code: 'ne', name: 'नेपाली', dir: 'ltr' },
	{ code: 'nl-NL', name: 'Nederlands', dir: 'ltr' },
	{ code: 'oc', name: 'Occitan', dir: 'ltr' },
	{ code: 'pl-PL', name: 'Polski', dir: 'ltr' },
	{ code: 'pt-BR', name: 'Português (Brasil)', dir: 'ltr' },
	{ code: 'pt', name: 'Português (Portugal)', dir: 'ltr' },
	{ code: 'ro', name: 'Română', dir: 'ltr' },
	{ code: 'ru-RU', name: 'Русский', dir: 'ltr' },
	{ code: 'sk', name: 'Slovenčina', dir: 'ltr' },
	{ code: 'sv', name: 'Svenska', dir: 'ltr' },
	{ code: 'tr-TR', name: 'Türkçe', dir: 'ltr' },
	{ code: 'uk-UA', name: 'Українська', dir: 'ltr' },
	{ code: 'vi', name: 'Tiếng Việt', dir: 'ltr' },
	{ code: 'zh-CN', name: '简体中文', dir: 'ltr' },
	{ code: 'zh-TW', name: '繁體中文', dir: 'ltr' }
];

export const DEFAULT_LOCALE = 'en-US';

const CODES = LOCALES.map((locale) => locale.code);

export const isSupportedLocale = (code: string): boolean => CODES.includes(code);

export const localeInfo = (code: string): LocaleInfo =>
	LOCALES.find((locale) => locale.code === code) ?? LOCALES.find((l) => l.code === DEFAULT_LOCALE)!;

export const directionOf = (code: string): Direction => localeInfo(code).dir;

/** Tags the generic matcher would put on the wrong variant: traditional Chinese, European Portuguese. */
const VARIANTS: [RegExp, string][] = [
	[/^zh-(Hant|TW|HK|MO)(-|$)/i, 'zh-TW'],
	[/^pt-(PT|AO|MZ|CV|GW|ST|TL|GQ|MO)(-|$)/i, 'pt']
];

/**
 * The supported locale that best fits the languages a person asked for, most wanted first: a
 * tag that matches exactly, else one of the same language (`pt-PT` gets `pt`, `de-AT` gets
 * `de-DE`), else `en-US`. The same algorithm Spliit uses (`@formatjs/intl-localematcher`).
 */
export function matchLocale(requested: readonly string[] | undefined): string {
	const tags = (requested ?? []).filter((tag) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/.test(tag));
	if (tags.length === 0) return DEFAULT_LOCALE;
	const mapped = tags.map((tag) => VARIANTS.find(([pattern]) => pattern.test(tag))?.[1] ?? tag);
	try {
		return match(mapped, CODES, DEFAULT_LOCALE);
	} catch {
		return DEFAULT_LOCALE;
	}
}
