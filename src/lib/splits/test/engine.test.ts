/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	computeOwed,
	distribute,
	evenPercentages,
	MAX_AMOUNT,
	MAX_PARTICIPANTS,
	MAX_TOTAL_WEIGHT,
	SplitError,
	type SplitInput
} from '../index.js';
import { SPLIT_MODES, type SplitMode } from '../../types.js';
import { assertInvariants, evenly, weighted } from './invariants.js';
import { oracleDistribute, oracleOwed } from './oracle.js';

function expense(
	seed: string,
	amount: number,
	paidFor: [string, number][],
	splitMode: SplitMode = 'EVENLY'
): SplitInput {
	return {
		seed,
		amount,
		splitMode,
		paidFor: paidFor.map(([participant, shares]) => ({ participant, shares }))
	};
}

const sorted = (owed: Map<string, number>) => [...owed.values()].sort((a, b) => a - b);

function splitError(fn: () => unknown): SplitError {
	try {
		fn();
	} catch (error) {
		expect(error).toBeInstanceOf(SplitError);
		return error as SplitError;
	}
	throw new Error('expected a SplitError');
}

describe('computeOwed: cases ported from Spliit', () => {
	it.each(SPLIT_MODES)('splits the whole amount and nothing more (%s)', (splitMode) => {
		const shares = splitMode === 'BY_AMOUNT' ? [3166, 3167, 3167] : [1, 1, 1];
		const input = expense(
			'e1',
			9500,
			[
				['alice', shares[0]],
				['bob', shares[1]],
				['carol', shares[2]]
			],
			splitMode
		);
		assertInvariants(input, computeOwed(input));
	});

	it('does not leave a stranded minor unit on an even split', () => {
		const owed = computeOwed(
			expense('e1', 9500, [
				['alice', 1],
				['bob', 1],
				['carol', 1]
			])
		);
		expect(sorted(owed)).toEqual([3166, 3167, 3167]);
	});

	it('ignores the stored shares in EVENLY mode', () => {
		const owed = computeOwed(
			expense('e1', 100, [
				['alice', 7],
				['bob', 1]
			])
		);
		expect(Object.fromEntries(owed)).toEqual({ alice: 50, bob: 50 });
	});

	it('splits BY_SHARES proportionally', () => {
		const owed = computeOwed(
			expense(
				'e1',
				100,
				[
					['alice', 100],
					['bob', 200]
				],
				'BY_SHARES'
			)
		);
		expect(Object.fromEntries(owed)).toEqual({ alice: 33, bob: 67 });
	});

	it('leaves exact BY_AMOUNT shares untouched', () => {
		const owed = computeOwed(
			expense(
				'e1',
				1000,
				[
					['alice', 333],
					['bob', 333],
					['carol', 334]
				],
				'BY_AMOUNT'
			)
		);
		expect(Object.fromEntries(owed)).toEqual({ alice: 333, bob: 333, carol: 334 });
	});

	it('uses BY_PERCENTAGE shares that do not add up to 100 % as a ratio', () => {
		const owed = computeOwed(
			expense(
				'e1',
				100,
				[
					['alice', 6000],
					['bob', 2000]
				],
				'BY_PERCENTAGE'
			)
		);
		expect(Object.fromEntries(owed)).toEqual({ alice: 75, bob: 25 });
	});

	// Changed from Spliit, which used them as a ratio: a mismatch is a write-time error.
	it('rejects BY_AMOUNT shares that do not add up to the amount', () => {
		const input = expense(
			'e1',
			100,
			[
				['alice', 30],
				['bob', 30]
			],
			'BY_AMOUNT'
		);
		expect(splitError(() => computeOwed(input)).code).toBe('amount-mismatch');
	});

	it('splits an income without losing a minor unit', () => {
		const owed = computeOwed(
			expense('e1', -9500, [
				['alice', 1],
				['bob', 1],
				['carol', 1]
			])
		);
		expect(sorted(owed)).toEqual([-3167, -3167, -3166]);
	});

	it('gives everyone nothing when the shares add up to zero', () => {
		const owed = computeOwed(
			expense(
				'e1',
				100,
				[
					['alice', 0],
					['bob', 0]
				],
				'BY_SHARES'
			)
		);
		expect(Object.fromEntries(owed)).toEqual({ alice: 0, bob: 0 });
	});

	it('handles an expense nobody was paid for', () => {
		expect(computeOwed(expense('e1', 100, [])).size).toBe(0);
	});

	it('does not depend on entry order', () => {
		const paidFor: [string, number][] = [
			['alice', 1],
			['bob', 1],
			['carol', 1]
		];
		expect(computeOwed(expense('e1', 100, [...paidFor].reverse()))).toEqual(
			computeOwed(expense('e1', 100, paidFor))
		);
	});

	it('gives the same expense the same split every time', () => {
		const input = expense('e1', 100, [
			['alice', 1],
			['bob', 1],
			['carol', 1]
		]);
		expect(computeOwed(input)).toEqual(computeOwed(input));
	});

	it('does not always give the leftover minor unit to the same participant', () => {
		const receivers = new Set<string>();
		for (let i = 0; i < 50; i++) {
			const owed = computeOwed(
				expense(`expense-${i}`, 100, [
					['alice', 1],
					['bob', 1],
					['carol', 1]
				])
			);
			for (const [id, v] of owed) if (v === 34) receivers.add(id);
		}
		expect(receivers).toEqual(new Set(['alice', 'bob', 'carol']));
	});
});

describe('distribute', () => {
	it('adds up when the amount does not divide evenly', () => {
		expect(distribute(9500, 3)).toEqual([3167, 3167, 3166]);
	});

	it('divides an even amount evenly', () => {
		expect(distribute(900, 3)).toEqual([300, 300, 300]);
	});

	// Changed from Spliit ([-3166, -3167, -3167]): an income mirrors the expense.
	it('mirrors a negative amount', () => {
		expect(distribute(-9500, 3)).toEqual([-3167, -3167, -3166]);
	});

	it('has nothing to distribute over nobody', () => {
		expect(distribute(100, 0)).toEqual([]);
	});

	it('spreads leftover units by the seed', () => {
		const result = distribute(102, 4, 'seed');
		expect(result).toEqual(oracleDistribute(102, 4, 'seed'));
		expect(result.reduce((s, v) => s + v, 0)).toBe(102);
	});
});

describe('evenPercentages', () => {
	it.each([
		[1, [10000]],
		[3, [3334, 3333, 3333]],
		[6, [1667, 1667, 1667, 1667, 1666, 1666]],
		[7, [1429, 1429, 1429, 1429, 1428, 1428, 1428]]
	])('%i participants', (n, expected) => {
		expect(evenPercentages(n)).toEqual(expected);
	});

	it('sums to 10000 for every n up to the participant limit', () => {
		for (let n = 1; n <= MAX_PARTICIPANTS; n++) {
			expect(evenPercentages(n).reduce((s, v) => s + v, 0)).toBe(10000);
		}
	});
});

describe('tie-break', () => {
	it('prefers the larger weight between equal remainders', () => {
		// 2 * 100 / 400 = 0.5 and 2 * 300 / 400 = 1.5: equal remainders, one unit left.
		for (const seed of ['a', 'b', 'c', 'd']) {
			const owed = computeOwed(weighted(seed, 2, [100, 300]));
			expect([...owed.values()]).toEqual([0, 2]);
		}
	});

	it('keeps the order among the others when a participant is added or removed', () => {
		const ids = Array.from({ length: 12 }, (_, i) => `participant${i}`);
		for (let e = 0; e < 300; e++) {
			const seed = `expense${e}`;
			const amount = 1000 + e;
			const full = computeOwed(
				expense(
					seed,
					amount,
					ids.map((id) => [id, 1])
				)
			);
			const removed = ids[e % ids.length];
			const fewer = ids.filter((id) => id !== removed);
			const part = computeOwed(
				expense(
					seed,
					amount,
					fewer.map((id) => [id, 1])
				)
			);
			const extra = (owed: Map<string, number>, id: string) =>
				owed.get(id)! > Math.min(...owed.values());
			for (const p of fewer) {
				for (const q of fewer) {
					if (extra(full, p) && !extra(full, q)) {
						expect(extra(part, q) && !extra(part, p)).toBe(false);
					}
				}
			}
		}
	});
});

describe('bounds', () => {
	it('matches the oracle at the largest amount and weights', () => {
		const cases: SplitInput[] = [
			weighted('max', MAX_AMOUNT, [1, MAX_TOTAL_WEIGHT - 1]),
			weighted('max', -MAX_AMOUNT, [1, MAX_TOTAL_WEIGHT - 1]),
			weighted('max', MAX_AMOUNT - 1, [MAX_TOTAL_WEIGHT / 2 - 1, MAX_TOTAL_WEIGHT / 2 + 1]),
			weighted(
				'max',
				MAX_AMOUNT,
				Array.from({ length: 100 }, (_, i) => 89_999 + (i % 3))
			),
			weighted(
				'max',
				MAX_AMOUNT,
				Array.from({ length: 100 }, () => MAX_TOTAL_WEIGHT / 100),
				'BY_PERCENTAGE'
			),
			evenly('max', MAX_AMOUNT, MAX_PARTICIPANTS),
			evenly('max', -MAX_AMOUNT, 7)
		];
		for (const input of cases) {
			const owed = computeOwed(input);
			expect(owed).toEqual(oracleOwed(input));
			assertInvariants(input, owed);
		}
	});

	it.each([
		['amount above the maximum', weighted('s', MAX_AMOUNT + 1, [1]), 'amount-out-of-range'],
		['amount below the minimum', weighted('s', -MAX_AMOUNT - 1, [1]), 'amount-out-of-range'],
		['fractional amount', weighted('s', 1.5, [1]), 'invalid-amount'],
		['NaN amount', weighted('s', NaN, [1]), 'invalid-amount'],
		[
			'total weight too large',
			weighted('s', 1, [MAX_TOTAL_WEIGHT, 1]),
			'total-weight-out-of-range'
		],
		['negative weight', weighted('s', 1, [2, -1]), 'invalid-weight'],
		['fractional weight', weighted('s', 1, [1.5]), 'invalid-weight'],
		['too many participants', evenly('s', 1, MAX_PARTICIPANTS + 1), 'invalid-count'],
		['unknown split mode', weighted('s', 1, [1], 'NOPE' as SplitMode), 'invalid-split-mode'],
		[
			'duplicate participant',
			expense('s', 1, [
				['a', 1],
				['a', 1]
			]),
			'duplicate-participant'
		]
	] as const)('rejects %s', (_, input, code) => {
		expect(splitError(() => computeOwed(input)).code).toBe(code);
	});

	it('accepts the largest total weight', () => {
		const input = weighted('s', MAX_AMOUNT, [MAX_TOTAL_WEIGHT]);
		expect([...computeOwed(input).values()]).toEqual([MAX_AMOUNT]);
	});

	it('rejects a bad count in distribute', () => {
		expect(splitError(() => distribute(1, -1)).code).toBe('invalid-count');
		expect(splitError(() => distribute(1, 1.5)).code).toBe('invalid-count');
		expect(splitError(() => distribute(1, MAX_PARTICIPANTS + 1)).code).toBe('invalid-count');
		expect(splitError(() => distribute(MAX_AMOUNT + 1, 2)).code).toBe('amount-out-of-range');
	});
});

// Stryker instruments the sources it mutates, which the text checks would flag.
describe.skipIf(process.env.STRYKER_MUTATOR_WORKER !== undefined)('source guard', () => {
	const dir = new URL('../', import.meta.url);
	const sources = readdirSync(dir).filter((f) => f.endsWith('.ts'));
	const code = (file: string) =>
		readFileSync(new URL(file, dir), 'utf8')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/\/\/.*$/gm, '')
			.replace(/'[^'\n]*'|`[^`]*`/g, "''");

	it.each(sources)('%s uses no float rounding or float parsing', (file) => {
		expect(code(file)).not.toMatch(/Math\.(round|ceil|pow|trunc)|toFixed|parseFloat|\*\*|BigInt/);
	});

	it.each(sources.filter((f) => f !== 'int.ts'))('%s does not divide', (file) => {
		expect(code(file)).not.toContain('/');
	});
});
