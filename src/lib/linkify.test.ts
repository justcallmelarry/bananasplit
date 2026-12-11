import { describe, expect, it } from 'vitest';
import { linkify } from './linkify.js';

const links = (text: string) => linkify(text).filter((s) => s.href);

describe('linkify', () => {
	it('returns plain text as one part, and nothing for nothing', () => {
		expect(linkify('Bring the tent.')).toEqual([{ text: 'Bring the tent.' }]);
		expect(linkify('')).toEqual([]);
	});

	it('links http, https and www addresses and keeps the text around them', () => {
		expect(linkify('Wifi: see https://example.com/wifi or www.example.org today')).toEqual([
			{ text: 'Wifi: see ' },
			{ text: 'https://example.com/wifi', href: 'https://example.com/wifi' },
			{ text: ' or ' },
			{ text: 'www.example.org', href: 'https://www.example.org/' },
			{ text: ' today' }
		]);
	});

	it('leaves sentence punctuation and unbalanced brackets out of the link', () => {
		expect(linkify('(see https://example.com/a).')).toEqual([
			{ text: '(see ' },
			{ text: 'https://example.com/a', href: 'https://example.com/a' },
			{ text: ').' }
		]);
		expect(links('Menu: https://example.com/x_(y)!')[0].text).toBe('https://example.com/x_(y)');
		expect(links('Really? https://example.com/a?b=1, ok')[0].text).toBe(
			'https://example.com/a?b=1'
		);
	});

	it('keeps newlines and spacing exactly', () => {
		const text = 'one\n\n  https://example.com\ntwo';
		expect(
			linkify(text)
				.map((s) => s.text)
				.join('')
		).toBe(text);
	});

	it('never links other schemes', () => {
		for (const text of [
			'javascript:alert(1)',
			'JaVaScRiPt:alert(1)',
			'data:text/html;base64,PHNjcmlwdD4=',
			'vbscript:msgbox(1)',
			'file:///etc/passwd',
			'ftp://example.com',
			'[x](javascript:alert(1))',
			'http://',
			'https:// spaced.example'
		]) {
			expect(links(text)).toEqual([]);
		}
	});

	it('does not link a javascript: URL hidden behind an http-looking prefix', () => {
		for (const { href } of links('https://example.com/<script>alert(1)</script>')) {
			expect(href).toMatch(/^https:\/\//);
		}
	});

	it('returns markup as text, so rendering it as text keeps it inert', () => {
		const text = '<img src=x onerror=alert(1)> <a href="javascript:alert(1)">x</a>';
		expect(linkify(text)).toEqual([{ text }]);
	});

	it('is fast on long input', () => {
		const start = performance.now();
		linkify('http://' + 'a'.repeat(100_000));
		linkify('www.'.repeat(20_000));
		expect(performance.now() - start).toBeLessThan(500);
	});
});
