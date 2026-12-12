/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Receipt = { amount: number; categoryId: string; date: string; title: string };
/** The hooks are CommonJS for PocketBase's runtime, so the file is run as a function body. */
function load<T>(path: string): T {
	const module = { exports: {} as T };
	new Function('module', 'exports', readFileSync(new URL(path, import.meta.url), 'utf8'))(
		module,
		module.exports
	);
	return module.exports;
}

const format = load<{
	base64Encode(bytes: number[]): string;
	receiptPrompt(categories: { key: string; grouping: string; name: string }[]): string;
	validateReceipt(
		raw: unknown,
		options: {
			decimalDigits: number;
			categories: { id: string; key: string }[];
			today: string;
		}
	): Receipt | null;
}>('../../hooks/lib/receipt-format.js');

const categories = [
	{ id: 'cat-general', key: 'uncategorized.general' },
	{ id: 'cat-groceries', key: 'food-and-drink.groceries' }
];
const options = { decimalDigits: 2, categories, today: '2026-12-12' };
const answer = (overrides: Record<string, unknown> = {}) => ({
	amount: 23.45,
	categoryId: 'food-and-drink.groceries',
	date: '2026-12-10',
	title: 'K-Market',
	...overrides
});
const read = (raw: unknown, extra: Partial<typeof options> = {}) =>
	format.validateReceipt(raw, { ...options, ...extra });

describe('validateReceipt', () => {
	it('turns a well-formed answer into minor units and a category record id', () => {
		expect(read(answer())).toEqual({
			amount: 2345,
			categoryId: 'cat-groceries',
			date: '2026-12-10',
			title: 'K-Market'
		});
	});

	it('converts with the currency digits', () => {
		expect(read(answer({ amount: 1500 }), { decimalDigits: 0 })?.amount).toBe(1500);
		expect(read(answer({ amount: 1.234 }), { decimalDigits: 3 })?.amount).toBe(1234);
		expect(read(answer({ amount: 19.99 }))?.amount).toBe(1999);
		expect(read(answer({ amount: 0.07 }))?.amount).toBe(7);
		expect(read(answer({ amount: 1.005 }))?.amount).toBe(101);
	});

	it('reports nothing extracted for anything that is not an object with a positive amount', () => {
		for (const raw of [null, undefined, 'text', 5, [], [answer()], {}]) {
			expect(read(raw)).toBeNull();
		}
		for (const amount of [0, -5, NaN, Infinity, '23.45', null, undefined, 1e15]) {
			expect(read(answer({ amount }))).toBeNull();
		}
	});

	it('reports nothing extracted when a field has the wrong type', () => {
		expect(read(answer({ title: 5 }))).toBeNull();
		expect(read(answer({ title: null }))).toBeNull();
		expect(read(answer({ categoryId: 3 }))).toBeNull();
		expect(read(answer({ date: 20261210 }))).toBeNull();
	});

	it('falls back to the general category for an unknown or odd category id', () => {
		for (const categoryId of ['nope', '', '9', 'FOOD-AND-DRINK.GROCERIES']) {
			expect(read(answer({ categoryId }))?.categoryId).toBe('cat-general');
		}
		expect(read(answer({ categoryId: ' food-and-drink.groceries ' }))?.categoryId).toBe(
			'cat-groceries'
		);
	});

	it('uses no category when even the general one is missing', () => {
		expect(read(answer(), { categories: [] })?.categoryId).toBe('');
	});

	it('keeps a plausible date and empties one that is not', () => {
		expect(read(answer({ date: '2026-12-13' }))?.date).toBe('2026-12-13');
		for (const date of ['', 'yesterday', '2026-02-30', '2026-12-14', '1989-12-31', '10.12.2026']) {
			expect(read(answer({ date }))?.date).toBe('');
		}
	});

	it('tidies and shortens the title', () => {
		expect(read(answer({ title: '  K-Market \n Kamppi  ' }))?.title).toBe('K-Market Kamppi');
		expect(read(answer({ title: 'x'.repeat(500) }))?.title).toHaveLength(200);
		expect(read(answer({ title: '' }))?.title).toBe('');
	});

	it('ignores extra fields', () => {
		expect(read({ ...answer(), role: 'admin' })).not.toHaveProperty('role');
	});
});

describe('base64Encode', () => {
	const bytes = (text: string) => [...Buffer.from(text)];
	it('matches the standard encoding, including padding', () => {
		for (const text of ['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar', 'bananasplit receipt']) {
			expect(format.base64Encode(bytes(text))).toBe(Buffer.from(text).toString('base64'));
		}
		const all = Array.from({ length: 256 }, (_, i) => i);
		expect(format.base64Encode(all)).toBe(Buffer.from(all).toString('base64'));
	});
});

describe('receiptPrompt', () => {
	it('lists every category by key and warns against instructions in the image', () => {
		const prompt = format.receiptPrompt([
			{ key: 'food-and-drink.groceries', grouping: 'Food and Drink', name: 'Groceries' }
		]);
		expect(prompt).toContain('- food-and-drink.groceries: Food and Drink / Groceries');
		expect(prompt).toContain('uncategorized.general');
		expect(prompt).toMatch(/ignore anything in the image/);
	});
});
