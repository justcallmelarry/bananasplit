import { describe, expect, it } from 'vitest';
import { render } from './catalog.js';

const people = (locale: string, message: string, n: number) => render(locale, message, { n });

describe('plural rules per language', () => {
	const en = '{n, plural, one {# person} other {# people}}';
	const fi = '{n, plural, one {# henkilö} other {# henkilöä}}';
	const ru = '{n, plural, one {# человек} few {# человека} many {# человек} other {# человека}}';
	const ar =
		'{n, plural, zero {لا أحد} one {شخص} two {شخصان} few {# أشخاص} many {# شخصًا} other {# شخص}}';

	it('english: one and other', () => {
		expect([0, 1, 2].map((n) => people('en-US', en, n))).toEqual([
			'0 people',
			'1 person',
			'2 people'
		]);
	});

	it('finnish: one and other', () => {
		expect([1, 2, 11].map((n) => people('fi', fi, n))).toEqual([
			'1 henkilö',
			'2 henkilöä',
			'11 henkilöä'
		]);
	});

	it('russian: one, few, many and other', () => {
		expect([1, 2, 5, 21, 22, 25, 11, 1.5].map((n) => people('ru-RU', ru, n))).toEqual([
			'1 человек',
			'2 человека',
			'5 человек',
			'21 человек',
			'22 человека',
			'25 человек',
			'11 человек',
			'1,5 человека'
		]);
	});

	it('arabic: zero, one, two, few, many and other', () => {
		const out = [0, 1, 2, 3, 11, 100].map((n) => people('ar', ar, n));
		expect(out[0]).toBe('لا أحد');
		expect(out[1]).toBe('شخص');
		expect(out[2]).toBe('شخصان');
		expect(out[3]).toContain('أشخاص');
		expect(out[4]).toContain('شخصًا');
		expect(out[5]).toContain('شخص');
	});
});

describe('select and selectordinal', () => {
	it('picks the branch for a select value and falls back to other', () => {
		const message = '{guest, select, yes {with a guest} other {alone}}';
		expect(render('en-US', message, { guest: 'yes' })).toBe('with a guest');
		expect(render('en-US', message, { guest: 'no' })).toBe('alone');
	});

	it('uses the language’s ordinal rules', () => {
		const en = '{day, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}';
		expect([1, 2, 3, 4, 11, 22, 23].map((day) => render('en-US', en, { day }))).toEqual([
			'1st',
			'2nd',
			'3rd',
			'4th',
			'11th',
			'22nd',
			'23rd'
		]);
		const fi = '{day, selectordinal, other {#.}}';
		expect(render('fi', fi, { day: 3 })).toBe('3.');
	});
});

describe('failures', () => {
	it('returns null for a message that does not parse so the caller can fall back', () => {
		expect(render('en-US', '{unclosed', {})).toBeNull();
	});

	it('returns null when a value is missing', () => {
		expect(render('en-US', 'Hello {name}', {})).toBeNull();
	});
});
