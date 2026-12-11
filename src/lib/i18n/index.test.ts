import { afterEach, describe, expect, it } from 'vitest';
import { i18n, m, mTry, resolveLocale } from './index.svelte.js';

afterEach(async () => {
	await i18n.activate('en-US');
});

describe('resolveLocale', () => {
	it('prefers a choice that has not reached the account yet', () => {
		expect(resolveLocale('de-DE', { code: 'fi', pending: true }, ['sv'])).toBe('fi');
	});

	it('then the account, then this device, then the browser', () => {
		expect(resolveLocale('de-DE', { code: 'fi', pending: false }, ['sv'])).toBe('de-DE');
		expect(resolveLocale(undefined, { code: 'fi', pending: false }, ['sv'])).toBe('fi');
		expect(resolveLocale(undefined, null, ['sv-SE', 'en'])).toBe('sv');
	});

	it('ignores an account language that is not supported and falls back to English', () => {
		expect(resolveLocale('en', null, undefined)).toBe('en-US');
		expect(resolveLocale('xx', null, ['yy'])).toBe('en-US');
	});
});

describe('messages', () => {
	it('renders ICU arguments and plurals', () => {
		expect(m('GroupRow.people', { n: 1 })).toBe('1 person');
		expect(m('GroupRow.people', { n: 3 })).toBe('3 people');
		expect(m('Cadence.monthlyOn', { day: 22 })).toBe('Every month on the 22nd');
	});

	it('loads a locale on demand and falls back to English for a message it lacks', async () => {
		expect(i18n.has('fi')).toBe(false);
		await i18n.activate('fi');
		expect(i18n.locale).toBe('fi');
		expect(i18n.has('fi')).toBe(true);
		expect(m('Navbar.signOut')).toBe('Sign out');
	});

	it('uses the translation when there is one', async () => {
		await i18n.activate('fi');
		expect(m('Navbar.groups')).toBe('Ryhmät');
		expect(m('Common.cancel')).toBe('Peruuta');
	});

	it('has nothing for a key no catalogue knows, and mTry says so', () => {
		expect(mTry('No.Such.key')).toBeUndefined();
	});

	it('sets the direction from the language', async () => {
		await i18n.activate('ar');
		expect(i18n.dir).toBe('rtl');
		await i18n.activate('en-US');
		expect(i18n.dir).toBe('ltr');
	});
});
