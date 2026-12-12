import { describe, expect, it } from 'vitest';
import { receiptFromQuery, receiptQuery } from './receipt.js';

const ids = new Set(['cat000000000001', 'cat000000000002']);
const DOC = 'abcde1234567890';
const parse = (query: string) => receiptFromQuery(new URLSearchParams(query), ids);

describe('receiptQuery and receiptFromQuery', () => {
	it('round-trips a reading, including characters that need escaping', () => {
		const input = {
			documentId: DOC,
			amount: 2345,
			title: 'Café & Bar: "Lunch"',
			date: '2026-03-04',
			categoryId: 'cat000000000001'
		};
		expect(parse(receiptQuery(input))).toEqual(input);
	});

	it('leaves out what was not read', () => {
		const query = receiptQuery({
			documentId: DOC,
			amount: 500,
			title: '',
			date: '',
			categoryId: ''
		});
		expect(query).toBe(`receipt=${DOC}&amount=500`);
		expect(parse(query)).toEqual({
			documentId: DOC,
			amount: 500,
			title: '',
			date: '',
			categoryId: ''
		});
	});

	it('is null without a picture or with an amount that is not a positive whole number', () => {
		expect(parse('amount=500')).toBeNull();
		expect(parse(`receipt=short&amount=500`)).toBeNull();
		expect(parse(`receipt=${DOC.toUpperCase()}&amount=500`)).toBeNull();
		for (const amount of ['', '0', '-5', '1.5', 'abc', '99999999999999999999', '10000000001']) {
			expect(parse(`receipt=${DOC}&amount=${amount}`), amount).toBeNull();
		}
		expect(parse(`receipt=${DOC}`)).toBeNull();
	});

	it('ignores a date that is not one and a category the app does not have', () => {
		const result = parse(`receipt=${DOC}&amount=500&date=2026-13-45&category=other`);
		expect(result).toMatchObject({ date: '', categoryId: '' });
		expect(parse(`receipt=${DOC}&amount=500&date=yesterday`)?.date).toBe('');
	});

	it('shortens a very long title', () => {
		expect(parse(`receipt=${DOC}&amount=5&title=${'x'.repeat(900)}`)?.title).toHaveLength(200);
	});
});
