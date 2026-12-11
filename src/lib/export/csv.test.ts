import { describe, expect, it } from 'vitest';
import { neutraliseFormula, numeric, serializeCsv } from './csv.js';

const body = (csv: string) => csv.replace(/^﻿/, '');

describe('serializeCsv', () => {
	it('writes CRLF lines after a byte order mark, ending with a line break', () => {
		const csv = serializeCsv([
			['a', 'b'],
			['c', 'd']
		]);
		expect(csv.startsWith('﻿')).toBe(true);
		expect(body(csv)).toBe('a,b\r\nc,d\r\n');
	});

	it('quotes cells holding a comma, a quote or a line break, and doubles the quotes', () => {
		expect(body(serializeCsv([['a,b', 'say "hi"', 'one\ntwo', 'one\r\ntwo', 'plain']]))).toBe(
			'"a,b","say ""hi""","one\ntwo","one\r\ntwo",plain\r\n'
		);
	});

	it('leaves null empty and numbers as they are', () => {
		expect(body(serializeCsv([[null, numeric('-12.50'), numeric('0.00')]]))).toBe(
			',-12.50,0.00\r\n'
		);
	});

	it('keeps accents and other scripts intact', () => {
		expect(body(serializeCsv([['Åsa', 'Ça va', '日本語']]))).toBe('Åsa,Ça va,日本語\r\n');
	});
});

describe('formula injection', () => {
	it('prefixes text that a spreadsheet would run', () => {
		for (const text of ['=1+1', '+1', '-1', '@SUM(A1)', '\tcmd', '\rcmd', '=HYPERLINK("x")']) {
			expect(neutraliseFormula(text)).toBe(`'${text}`);
		}
	});

	it('leaves other text alone, including a formula character that is not first', () => {
		for (const text of ['', 'lunch', '1=1', 'a-b', 'x@y.z', "'=already", ' =1']) {
			expect(neutraliseFormula(text)).toBe(text);
		}
	});

	it('applies to every text cell but not to numbers', () => {
		expect(body(serializeCsv([['=cmd|calc', numeric('-5.00')]]))).toBe("'=cmd|calc,-5.00\r\n");
	});

	it('is applied before quoting, so a quoted formula is neutralised too', () => {
		expect(body(serializeCsv([['=a,b']]))).toBe(`"'=a,b"\r\n`);
	});
});
