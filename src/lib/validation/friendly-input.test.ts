import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	parseStrictDecimal,
	resolveFriendlyBody,
	type FriendlyDirectory
} from './friendly-input.js';

const directory: FriendlyDirectory = {
	participants: [
		{ id: 'p1', name: 'Anna' },
		{ id: 'p2', name: 'Bob' },
		{ id: 'p3', name: 'Cleo' }
	],
	categories: [
		{ id: 'c1', key: 'food-and-drink.groceries' },
		{ id: 'c2', key: 'uncategorized.general' }
	],
	currencyCode: 'EUR'
};

const ok = (body: Record<string, unknown>, dir = directory) => {
	const result = resolveFriendlyBody(body, dir);
	if (result.errors) throw new Error(JSON.stringify(result.errors));
	return result.body;
};
const errors = (body: Record<string, unknown>, dir = directory) =>
	resolveFriendlyBody(body, dir).errors;

describe('parseStrictDecimal', () => {
	it('reads plain decimals exactly', () => {
		expect(parseStrictDecimal('12.30', 2)).toEqual({ ok: true, units: 1230 });
		expect(parseStrictDecimal('12.3', 2)).toEqual({ ok: true, units: 1230 });
		expect(parseStrictDecimal('12', 2)).toEqual({ ok: true, units: 1200 });
		expect(parseStrictDecimal('0.05', 2)).toEqual({ ok: true, units: 5 });
		expect(parseStrictDecimal('-4.10', 2)).toEqual({ ok: true, units: -410 });
		expect(parseStrictDecimal('500', 0)).toEqual({ ok: true, units: 500 });
		expect(parseStrictDecimal('1.234', 3)).toEqual({ ok: true, units: 1234 });
	});

	it('never rounds', () => {
		expect(parseStrictDecimal('12.345', 2)).toEqual({ ok: false, error: 'tooManyDecimals' });
		expect(parseStrictDecimal('12.5', 0)).toEqual({ ok: false, error: 'tooManyDecimals' });
	});

	it.each([
		'1,234.50',
		'12,30',
		' 12.30',
		'12.30 ',
		'+5',
		'1e3',
		'.5',
		'5.',
		'',
		'-',
		'abc',
		'1 234',
		'--1'
	])('refuses %j', (text) => {
		expect(parseStrictDecimal(text, 2)).toMatchObject({ ok: false, error: 'invalid' });
	});

	it('refuses what is not a safe integer', () => {
		expect(parseStrictDecimal('99999999999999999999', 2)).toEqual({ ok: false, error: 'tooLarge' });
	});
});

describe('names and keys', () => {
	it('takes a participant by id or exact name, in every place one appears', () => {
		const body = ok({
			paidBy: 'Anna',
			paidFor: [
				{ participant: 'Bob', shares: 100 },
				{ participant: 'p3', shares: 100 }
			],
			category: 'food-and-drink.groceries'
		});
		expect(body).toMatchObject({
			paidBy: 'p1',
			paidFor: [{ participant: 'p2' }, { participant: 'p3' }],
			category: 'c1'
		});
		expect(ok({ paidBy: { name: 'Cleo' } }).paidBy).toBe('p3');
		expect(ok({ paidBy: { id: 'p2' } }).paidBy).toBe('p2');
		expect(ok({ category: 'c2' }).category).toBe('c2');
	});

	it('names the unknown value and lists the valid ones', () => {
		const result = errors({ paidBy: 'Anne', category: 'food.nothing' })!;
		expect(result.paidBy.code).toBe('invalid');
		expect(result.paidBy.message).toBe('Unknown participant "Anne". Valid: Anna, Bob, Cleo.');
		expect(result.category.code).toBe('invalid');
		expect(result.category.message).toContain('"food.nothing"');
	});

	it('is case sensitive and refuses ambiguous names', () => {
		expect(errors({ paidBy: 'anna' })!.paidBy.code).toBe('invalid');
		const twins = {
			...directory,
			participants: [
				{ id: 'a', name: 'Sam' },
				{ id: 'b', name: 'Sam' }
			]
		};
		expect(errors({ paidBy: 'Sam' }, twins)!.paidBy.code).toBe('ambiguous');
		expect(ok({ paidBy: 'b' }, twins).paidBy).toBe('b');
	});

	it('leaves empty and non-text values to the validator', () => {
		expect(ok({ paidBy: '' }).paidBy).toBe('');
		expect(ok({ paidBy: 7 }).paidBy).toBe(7);
		expect(ok({ category: '' }).category).toBe('');
		expect('category' in ok({})).toBe(false);
	});
});

describe('amountDecimal', () => {
	it('becomes minor units of the group currency', () => {
		expect(ok({ amountDecimal: '12.30' })).toEqual({ amount: 1230 });
		expect(ok({ amountDecimal: '-12.30' })).toEqual({ amount: -1230 });
		expect(ok({ amountDecimal: '500' }, { ...directory, currencyCode: 'JPY' })).toEqual({
			amount: 500
		});
		expect(ok({ amountDecimal: '1.234' }, { ...directory, currencyCode: 'KWD' })).toEqual({
			amount: 1234
		});
		expect(ok({ amountDecimal: '1.25' }, { ...directory, currencyCode: '' })).toEqual({
			amount: 125
		});
	});

	it('refuses a number, too many decimals and separators', () => {
		expect(errors({ amountDecimal: 12.3 })!.amountDecimal.code).toBe('invalid');
		expect(errors({ amountDecimal: '12.345' })!.amountDecimal.code).toBe('tooManyDecimals');
		expect(errors({ amountDecimal: '1,234.50' })!.amountDecimal.code).toBe('invalid');
		expect(
			errors({ amountDecimal: '12.5' }, { ...directory, currencyCode: 'JPY' })!.amountDecimal.code
		).toBe('tooManyDecimals');
	});

	it('may be given with amount when they agree', () => {
		expect(ok({ amount: 1230, amountDecimal: '12.30' })).toEqual({ amount: 1230 });
		expect(errors({ amount: 1000, amountDecimal: '12.30' })!.amountDecimal.code).toBe('mismatch');
	});

	it('reads the original amount in the original currency', () => {
		expect(ok({ originalAmountDecimal: '250', originalCurrency: 'JPY' })).toEqual({
			originalAmount: 250,
			originalCurrency: 'JPY'
		});
		expect(errors({ originalAmountDecimal: '2.50' })!.originalAmountDecimal.code).toBe(
			'originalCurrencyRequired'
		);
		expect(
			errors({ originalAmountDecimal: '2.5', originalCurrency: 'JPY' })!.originalAmountDecimal.code
		).toBe('tooManyDecimals');
	});
});

describe('split', () => {
	it('EVENLY lists the participants', () => {
		expect(ok({ split: { mode: 'EVENLY', participants: ['Anna', 'p2'] } })).toEqual({
			splitMode: 'EVENLY',
			paidFor: [
				{ participant: 'p1', shares: 100 },
				{ participant: 'p2', shares: 100 }
			]
		});
	});

	it('BY_SHARES, BY_PERCENTAGE and BY_AMOUNT scale like the form does', () => {
		expect(ok({ split: { mode: 'BY_SHARES', shares: { Anna: 2, Bob: '1.5' } } })).toEqual({
			splitMode: 'BY_SHARES',
			paidFor: [
				{ participant: 'p1', shares: 200 },
				{ participant: 'p2', shares: 150 }
			]
		});
		expect(
			ok({ split: { mode: 'BY_PERCENTAGE', percentages: { Anna: '33.33', Bob: '66.67' } } }).paidFor
		).toEqual([
			{ participant: 'p1', shares: 3333 },
			{ participant: 'p2', shares: 6667 }
		]);
		expect(
			ok({ split: { mode: 'BY_AMOUNT', amounts: { Anna: '4.10', Bob: '8.20' } } }).paidFor
		).toEqual([
			{ participant: 'p1', shares: 410 },
			{ participant: 'p2', shares: 820 }
		]);
	});

	it('refuses imprecise or misplaced values instead of rounding', () => {
		expect(
			errors({ split: { mode: 'BY_PERCENTAGE', percentages: { Anna: '33.333' } } })![
				'split.percentages.Anna'
			].code
		).toBe('tooManyDecimals');
		expect(
			errors({ split: { mode: 'BY_PERCENTAGE', percentages: { Anna: 50 } } })![
				'split.percentages.Anna'
			].code
		).toBe('invalid');
		expect(
			errors({ split: { mode: 'BY_AMOUNT', amounts: { Anna: '4.105' } } })!['split.amounts.Anna']
				.code
		).toBe('tooManyDecimals');
		expect(
			errors({ split: { mode: 'BY_AMOUNT', amounts: { Anna: '-4' } } })!['split.amounts.Anna'].code
		).toBe('invalid');
		expect(
			errors({ split: { mode: 'BY_SHARES', shares: { Anna: 1.5 } } })!['split.shares.Anna'].code
		).toBe('invalid');
		expect(errors({ split: { mode: 'EVENLY', shares: { Anna: 1 } } })!['split.shares'].code).toBe(
			'invalid'
		);
	});

	it('names unknown and duplicate participants', () => {
		expect(
			errors({ split: { mode: 'BY_SHARES', shares: { Anne: 1 } } })!['split.shares.Anne'].message
		).toContain('Valid: Anna, Bob, Cleo');
		expect(
			errors({ split: { mode: 'EVENLY', participants: ['Anna', 'p1'] } })!['split.participants.1']
				.code
		).toBe('duplicate');
		expect(
			errors({ split: { mode: 'EVENLY', participants: [] } })!['split.participants'].code
		).toBe('invalid');
		expect(errors({ split: { mode: 'NOPE' } })!['split.mode'].code).toBe('invalid');
	});

	it('cannot be combined with the raw form', () => {
		const split = { mode: 'EVENLY', participants: ['Anna'] };
		expect(errors({ split, paidFor: [] })!.split.code).toBe('conflictsWithRaw');
		expect(errors({ split, splitMode: 'EVENLY' })!.split.code).toBe('conflictsWithRaw');
	});

	it('gives the same raw payload as writing it out, for 2 to 20 participants and every mode', () => {
		const names = Array.from({ length: 20 }, (_, i) => ({ id: `id${i}`, name: `Person ${i}` }));
		const dir = { ...directory, participants: names };
		fc.assert(
			fc.property(
				fc.integer({ min: 2, max: 20 }),
				fc.constantFrom('EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'),
				fc.array(fc.integer({ min: 1, max: 9999 }), { minLength: 20, maxLength: 20 }),
				(count, mode, weights) => {
					const chosen = names.slice(0, count);
					const text = (n: number, digits: number) => (n / 10 ** digits).toFixed(digits);
					let split: Record<string, unknown>;
					let raw: number[];
					if (mode === 'EVENLY') {
						split = { mode, participants: chosen.map((p) => p.name) };
						raw = chosen.map(() => 100);
					} else {
						const values = chosen.map((_, i) => weights[i]);
						const key = { BY_SHARES: 'shares', BY_PERCENTAGE: 'percentages', BY_AMOUNT: 'amounts' }[
							mode
						]!;
						const digits = mode === 'BY_AMOUNT' ? 2 : 2;
						split = {
							mode,
							[key]: Object.fromEntries(chosen.map((p, i) => [p.name, text(values[i], digits)]))
						};
						raw = values;
					}
					const body = ok({ split }, dir);
					expect(body.splitMode).toBe(mode);
					expect(body.paidFor).toEqual(
						chosen.map((p, i) => ({ participant: p.id, shares: raw[i] }))
					);
				}
			)
		);
	});
});

describe('the rest of the body', () => {
	it('is kept as it is, and the input is not changed', () => {
		const body = { title: 'Dinner', notes: 'x', expenseDate: '2026-09-01', externalId: 'a' };
		const copy = structuredClone(body);
		expect(ok({ ...body, amountDecimal: '1.00' })).toEqual({ ...body, amount: 100 });
		expect(body).toEqual(copy);
	});
});
