import { describe, expect, it } from 'vitest';
import {
	autoFormatLocale,
	DEFAULT_CHOICE,
	FORMAT_LOCALES,
	formatLocaleLabel,
	formatPreview,
	isValidFormatLocale,
	parseStoredPrefs,
	reconcile,
	type StoredPrefs
} from './format-prefs.js';

describe('autoFormatLocale', () => {
	it('gives an English browser in Finland the Finnish patterns ICU lacks for en-FI', () => {
		expect(autoFormatLocale(['en-FI', 'en'])).toBe('fi-FI');
		expect(autoFormatLocale(['en-DE'])).toBe('de-DE');
	});

	it('keeps regions ICU has patterns for, and the language itself', () => {
		expect(autoFormatLocale(['en-GB'])).toBe('en-GB');
		expect(autoFormatLocale(['en-US'])).toBe('en-US');
		expect(autoFormatLocale(['en-ZA'])).toBe('en-ZA');
		expect(autoFormatLocale(['sv-SE'])).toBe('sv-SE');
	});

	it('does not swap in a right-to-left or non-Latin-digit region language', () => {
		expect(autoFormatLocale(['en-IL'])).toBe('en-IL');
		expect(autoFormatLocale(['en-EG'])).toBe('en-EG');
	});

	it('takes the first language that names a region', () => {
		expect(autoFormatLocale(['en', 'sv-SE'])).toBe('sv-SE');
		expect(autoFormatLocale(['en', 'en-GB', 'fi-FI'])).toBe('en-GB');
	});

	it('falls back to the first language without a region, and to nothing without languages', () => {
		expect(autoFormatLocale(['fi'])).toBe('fi');
		expect(autoFormatLocale([])).toBeUndefined();
		expect(autoFormatLocale(undefined)).toBeUndefined();
	});

	it('ignores tags the engine cannot use', () => {
		expect(autoFormatLocale(['not a tag', 'de-DE'])).toBe('de-DE');
	});
});

describe('isValidFormatLocale', () => {
	it('accepts real tags and refuses the rest', () => {
		expect(isValidFormatLocale('fi-FI')).toBe(true);
		expect(isValidFormatLocale('en')).toBe(true);
		expect(isValidFormatLocale('')).toBe(false);
		expect(isValidFormatLocale('not a tag')).toBe(false);
		expect(isValidFormatLocale('x'.repeat(40))).toBe(false);
	});

	it('knows every curated locale', () => {
		for (const tag of FORMAT_LOCALES) expect(isValidFormatLocale(tag), tag).toBe(true);
	});
});

describe('parseStoredPrefs', () => {
	it('is Auto with symbols when nothing usable is stored', () => {
		const empty = { ...DEFAULT_CHOICE, pending: null };
		expect(parseStoredPrefs(null)).toEqual(empty);
		expect(parseStoredPrefs('{')).toEqual(empty);
		expect(parseStoredPrefs('7')).toEqual(empty);
		expect(parseStoredPrefs('null')).toEqual(empty);
	});

	it('reads a stored choice and drops invalid parts', () => {
		expect(
			parseStoredPrefs(
				JSON.stringify({ formatLocale: 'sv-SE', display: 'code', pending: { userId: 'u1' } })
			)
		).toEqual({
			...DEFAULT_CHOICE,
			formatLocale: 'sv-SE',
			display: 'code',
			pending: { userId: 'u1' }
		});
		expect(
			parseStoredPrefs(JSON.stringify({ formatLocale: 'nope nope', display: 'wide', pending: {} }))
		).toEqual({ ...DEFAULT_CHOICE, pending: { userId: null } });
	});

	it('keeps known date formats and drops unknown ones', () => {
		const read = (value: object) => parseStoredPrefs(JSON.stringify({ ...value, pending: null }));
		expect(read({ dateShort: 'iso', dateLong: 'mdy' })).toMatchObject({
			dateShort: 'iso',
			dateLong: 'mdy'
		});
		expect(read({ dateShort: 'dmy-dot', dateLong: 'dmy' })).toMatchObject({
			dateShort: 'dmy-dot',
			dateLong: 'dmy'
		});
		expect(read({ dateShort: 'yyyy', dateLong: 7 })).toMatchObject({
			dateShort: 'iso',
			dateLong: 'iso'
		});
		expect(read({})).toMatchObject({ dateShort: 'iso', dateLong: 'iso' });
		expect(read({ dateShort: '', dateLong: '' })).toMatchObject({ dateShort: '', dateLong: '' });
	});
});

describe('reconcile', () => {
	const stored = (over: Partial<StoredPrefs>): StoredPrefs => ({
		...DEFAULT_CHOICE,
		pending: null,
		...over
	});
	/** What a new account starts with. */
	const fresh = { date_short: 'iso', date_long: 'iso' };

	it('adopts the account when nothing is waiting', () => {
		const out = reconcile(stored({ formatLocale: 'de-DE' }), {
			id: 'u1',
			...fresh,
			format_locale: 'fi-FI',
			currency_display: 'code'
		});
		expect(out).toEqual({
			choice: { ...DEFAULT_CHOICE, formatLocale: 'fi-FI', display: 'code' },
			push: false,
			keepPending: false
		});
	});

	it('adopts the account date formats', () => {
		const out = reconcile(stored({}), { id: 'u1', date_short: 'iso', date_long: 'dmy' });
		expect(out.choice).toMatchObject({ dateShort: 'iso', dateLong: 'dmy' });
	});

	it('sends a changed date format made while this user was signed in', () => {
		const out = reconcile(stored({ dateShort: 'iso', pending: { userId: 'u1' } }), {
			id: 'u1',
			date_short: 'dmy'
		});
		expect(out).toMatchObject({ push: true, keepPending: true });
		expect(out.choice.dateShort).toBe('iso');
	});

	it('sends a change made while this user was signed in', () => {
		const out = reconcile(stored({ formatLocale: 'de-DE', pending: { userId: 'u1' } }), {
			id: 'u1',
			format_locale: 'fi-FI',
			currency_display: 'symbol'
		});
		expect(out).toEqual({
			choice: { ...DEFAULT_CHOICE, formatLocale: 'de-DE', display: 'symbol' },
			push: true,
			keepPending: true
		});
	});

	it('does not send what the account already has', () => {
		const out = reconcile(stored({ formatLocale: 'fi-FI', pending: { userId: 'u1' } }), {
			id: 'u1',
			...fresh,
			format_locale: 'fi-FI'
		});
		expect(out).toMatchObject({ push: false, keepPending: false });
	});

	it('offers a signed-out choice to an account with none', () => {
		const out = reconcile(stored({ formatLocale: 'sv-SE', pending: { userId: null } }), {
			id: 'u1',
			...fresh
		});
		expect(out).toEqual({
			choice: { ...DEFAULT_CHOICE, formatLocale: 'sv-SE', display: 'symbol' },
			push: true,
			keepPending: true
		});
	});

	it('offers a signed-out choice to an older account that never chose, with regional dates', () => {
		const out = reconcile(stored({ formatLocale: 'sv-SE', pending: { userId: null } }), {
			id: 'u1',
			date_short: '',
			date_long: ''
		});
		expect(out).toMatchObject({ push: true, choice: { formatLocale: 'sv-SE', dateShort: 'iso' } });
	});

	it('lets an older account with only its locale chosen win, keeping its regional dates', () => {
		const out = reconcile(stored({ formatLocale: 'sv-SE', pending: { userId: null } }), {
			id: 'u1',
			format_locale: 'en-GB'
		});
		expect(out).toMatchObject({
			push: false,
			choice: { formatLocale: 'en-GB', dateShort: '', dateLong: '' }
		});
	});

	it('lets the account win over a signed-out choice', () => {
		const out = reconcile(stored({ formatLocale: 'sv-SE', pending: { userId: null } }), {
			id: 'u1',
			...fresh,
			format_locale: 'en-GB'
		});
		expect(out).toEqual({
			choice: { ...DEFAULT_CHOICE, formatLocale: 'en-GB', display: 'symbol' },
			push: false,
			keepPending: false
		});
	});

	it("never sends another account's change", () => {
		const out = reconcile(stored({ formatLocale: 'sv-SE', pending: { userId: 'u2' } }), {
			id: 'u1',
			format_locale: 'en-GB'
		});
		expect(out.push).toBe(false);
		expect(out.choice.formatLocale).toBe('en-GB');
	});
});

describe('formatPreview', () => {
	it('shows the amount and date the way the format writes them', () => {
		const regional = { ...DEFAULT_CHOICE, dateShort: '', dateLong: '' } as const;
		const fi = formatPreview({ ...regional, formatLocale: 'fi-FI' }, undefined);
		expect(fi.money).toMatch(/^1\s234\s567,89\s€$/u);
		expect(fi.shortDate).toBe('12.3.2026');
		const us = formatPreview({ ...regional, formatLocale: 'en-US' }, undefined);
		expect(us.money).toBe('€1,234,567.89');
		expect(us.shortDate).toBe('3/12/2026');
		expect(us.longDate).toBe('Mar 12, 2026');
	});

	it('writes the chosen date formats whatever the regional format is', () => {
		const choice = {
			...DEFAULT_CHOICE,
			formatLocale: 'en-US',
			dateShort: 'iso',
			dateLong: 'dmy'
		} as const;
		const preview = formatPreview(choice, undefined);
		expect(preview.shortDate).toBe('2026-03-12');
		expect(preview.longDate).toBe('12 Mar 2026');
	});

	it('uses the ISO code when asked to', () => {
		expect(
			formatPreview({ ...DEFAULT_CHOICE, formatLocale: 'en-US', display: 'code' }, undefined).money
		).toMatch(/^EUR\s1,234,567\.89$/u);
	});

	it('follows the fallback for Auto', () => {
		expect(formatPreview(DEFAULT_CHOICE, 'de-DE').money).toMatch(/^1\.234\.567,89\s€$/u);
	});
});

describe('formatLocaleLabel', () => {
	it('names a tag in the interface language', () => {
		expect(formatLocaleLabel('fi-FI', 'en')).toBe('Finnish (Finland)');
	});
});
