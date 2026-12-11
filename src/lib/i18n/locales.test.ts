import { describe, expect, it } from 'vitest';
import {
	DEFAULT_LOCALE,
	directionOf,
	isSupportedLocale,
	LOCALES,
	localeInfo,
	matchLocale
} from './locales.js';

describe('matchLocale', () => {
	it('takes an exact match', () => {
		expect(matchLocale(['fi'])).toBe('fi');
		expect(matchLocale(['pt-BR'])).toBe('pt-BR');
		expect(matchLocale(['zh-TW'])).toBe('zh-TW');
	});

	it('maps a language to the supported variant of it', () => {
		expect(matchLocale(['de'])).toBe('de-DE');
		expect(matchLocale(['de-AT'])).toBe('de-DE');
		expect(matchLocale(['fr-CA'])).toBe('fr-FR');
		expect(matchLocale(['ru'])).toBe('ru-RU');
		expect(matchLocale(['en-GB'])).toBe('en-US');
	});

	it('tells the Portuguese and Chinese variants apart', () => {
		expect(matchLocale(['pt-PT'])).toBe('pt');
		expect(matchLocale(['pt'])).toBe('pt');
		expect(matchLocale(['zh'])).toBe('zh-CN');
		expect(matchLocale(['zh-Hans-CN'])).toBe('zh-CN');
		expect(matchLocale(['zh-Hant'])).toBe('zh-TW');
		expect(matchLocale(['zh-HK'])).toBe('zh-TW');
	});

	it('goes down the list until something fits', () => {
		expect(matchLocale(['xx', 'sv-SE', 'en'])).toBe('sv');
		expect(matchLocale(['tlh', 'fi-FI'])).toBe('fi');
	});

	it('falls back to en-US', () => {
		expect(matchLocale([])).toBe(DEFAULT_LOCALE);
		expect(matchLocale(undefined)).toBe(DEFAULT_LOCALE);
		expect(matchLocale(['xx'])).toBe(DEFAULT_LOCALE);
		expect(matchLocale(['not a tag', '*'])).toBe(DEFAULT_LOCALE);
	});
});

describe('locales', () => {
	it('lists Spliit’s 38 locales once each', () => {
		expect(LOCALES).toHaveLength(38);
		expect(new Set(LOCALES.map((l) => l.code)).size).toBe(38);
		expect(isSupportedLocale('en-US')).toBe(true);
		expect(isSupportedLocale('en')).toBe(false);
	});

	it('flips the layout for Arabic, Persian and Hebrew only', () => {
		expect(LOCALES.filter((l) => l.dir === 'rtl').map((l) => l.code)).toEqual(['ar', 'fa', 'he']);
		expect(directionOf('he')).toBe('rtl');
		expect(directionOf('fi')).toBe('ltr');
		expect(directionOf('nonsense')).toBe('ltr');
		expect(localeInfo('nonsense').code).toBe(DEFAULT_LOCALE);
	});
});
