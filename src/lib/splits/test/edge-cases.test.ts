import { describe, expect, it } from 'vitest';
import { computeOwed, distribute, SplitError, type SplitInput } from '../index.js';
import { oracleDistribute, oracleOwed } from './oracle.js';

const input = (overrides: Partial<SplitInput>): SplitInput => ({
	seed: 'seed',
	amount: 100,
	splitMode: 'BY_SHARES',
	paidFor: [
		{ participant: 'a', shares: 100 },
		{ participant: 'b', shares: 100 }
	],
	...overrides
});

const failure = (run: () => unknown): SplitError => {
	try {
		run();
	} catch (error) {
		expect(error).toBeInstanceOf(SplitError);
		return error as SplitError;
	}
	throw new Error('did not throw');
};

describe('error messages', () => {
	it.each([
		[
			'invalid-amount',
			() => computeOwed(input({ amount: 1.5 })),
			'amount must be an integer, got 1.5'
		],
		[
			'amount-out-of-range',
			() => computeOwed(input({ amount: 1_000_000_001 })),
			'|amount| must be <= 1000000000'
		],
		['invalid-count', () => distribute(10, 101), 'count must be 0..100, got 101'],
		[
			'invalid-weight',
			() => computeOwed(input({ paidFor: [{ participant: 'a', shares: -1 }] })),
			'shares must be integers >= 0, got -1'
		],
		[
			'invalid-split-mode',
			() => computeOwed(input({ splitMode: 'BY_MAGIC' as never })),
			'unknown split mode BY_MAGIC'
		],
		[
			'duplicate-participant',
			() =>
				computeOwed(
					input({
						paidFor: [
							{ participant: 'x', shares: 1 },
							{ participant: 'x', shares: 1 }
						]
					})
				),
			'x appears twice'
		],
		[
			'amount-mismatch',
			() =>
				computeOwed(
					input({
						splitMode: 'BY_AMOUNT',
						paidFor: [
							{ participant: 'a', shares: 60 },
							{ participant: 'b', shares: 30 }
						]
					})
				),
			'shares must sum to 100'
		],
		[
			'amount-mismatch',
			() =>
				computeOwed(
					input({
						splitMode: 'BY_AMOUNT',
						paidFor: [
							{ participant: 'a', shares: 60 },
							{ participant: 'b', shares: 60 }
						]
					})
				),
			'shares must sum to 100'
		],
		[
			'total-weight-out-of-range',
			() =>
				computeOwed(
					input({
						paidFor: [
							{ participant: 'a', shares: 9_000_000 },
							{ participant: 'b', shares: 1 }
						]
					})
				),
			'total shares must be <= 9000000'
		]
	] as const)('%s says what is wrong', (code, run, message) => {
		const error = failure(run);
		expect(error.code).toBe(code);
		expect(error.message).toBe(message);
	});
});

describe('equal tie priorities', () => {
	// These two ids hash to the same priority under this seed, so only the id order is left.
	const seed = 'collide00000001';
	const ids = ['sfom79y0nebdgve', 't3r4sm5731o43q3'];

	it.each([1, -1])('give the extra unit to the lower id (amount %i)', (amount) => {
		for (const order of [ids, [...ids].reverse()]) {
			const split = input({
				seed,
				amount,
				splitMode: 'EVENLY',
				paidFor: order.map((participant) => ({ participant, shares: 100 }))
			});
			const owed = computeOwed(split);
			expect([...owed]).toEqual([
				[ids[0], amount],
				[ids[1], 0]
			]);
			expect(owed).toEqual(oracleOwed(split));
		}
	});
});

describe('equal tie priorities in distribute', () => {
	// Under this seed the positions 9 and 12 get the same priority, so only the position is left.
	const seed = 't1bt0pj3vtowdta';

	it('hand out the extra units like the oracle for every leftover', () => {
		for (const count of [13, 20, 50, 100]) {
			for (let leftover = 1; leftover < count; leftover++) {
				const amount = 7 * count + leftover;
				expect(distribute(amount, count, seed), `${amount} over ${count}`).toEqual(
					oracleDistribute(amount, count, seed)
				);
			}
		}
	});
});
