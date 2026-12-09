/// <reference types="node" />
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
	computeOwed,
	distribute,
	MAX_AMOUNT,
	MAX_TOTAL_WEIGHT,
	type SplitEntry,
	type SplitInput
} from '../index.js';
import type { SplitMode } from '../../types.js';
import { violations } from './invariants.js';
import { oracleDistribute, oracleOwed } from './oracle.js';

const RUNS = 1000;
/** Raise for the nightly run, e.g. SPLITS_ORACLE_RUNS=2000000. */
const ORACLE_RUNS = Number(process.env.SPLITS_ORACLE_RUNS ?? 50_000);

const count = fc.oneof(
	{ arbitrary: fc.integer({ min: 2, max: 20 }), weight: 8 },
	{ arbitrary: fc.constantFrom(1, 50, 100), weight: 2 }
);

/** Amounts as 0-, 2- and 3-decimal currencies would produce them, up to the cap, both signs. */
const amount = fc.oneof(
	fc.integer({ min: -MAX_AMOUNT, max: MAX_AMOUNT }),
	fc.integer({ min: -2000, max: 2000 }),
	fc.integer({ min: -1_000_000, max: 1_000_000 }).map((yen) => yen),
	fc.integer({ min: -100_000, max: 100_000 }).map((units) => units * 100),
	fc.integer({ min: -100_000, max: 100_000 }).map((units) => units * 1000 + 1),
	fc.constantFrom(MAX_AMOUNT, -MAX_AMOUNT, 1, -1, 0)
);

const ids = (n: number) =>
	fc.uniqueArray(
		fc.bigInt({ min: 0n, max: 36n ** 15n - 1n }).map((v) => v.toString(36)),
		{ minLength: n, maxLength: n }
	);

/** `n` non-negative integers summing to `total`. */
const cuts = (total: number, n: number) =>
	fc
		.array(fc.integer({ min: 0, max: total }), { minLength: n - 1, maxLength: n - 1 })
		.map((points) => {
			const sorted = [0, ...points.sort((a, b) => a - b), total];
			return sorted.slice(1).map((p, i) => p - sorted[i]);
		});

const shareWeights = (n: number) =>
	n <= 8
		? fc.array(
				fc.oneof(fc.integer({ min: 1, max: 1_000_000 }), fc.constantFrom(1, 100, 1_000_000)),
				{ minLength: n, maxLength: n }
			)
		: fc.array(fc.integer({ min: 1, max: MAX_TOTAL_WEIGHT / 100 }), { minLength: n, maxLength: n });

function weightsFor(mode: SplitMode, n: number, a: number): fc.Arbitrary<number[]> {
	switch (mode) {
		case 'EVENLY':
			return fc.constant(Array.from({ length: n }, () => 100));
		case 'BY_SHARES':
			return shareWeights(n);
		case 'BY_PERCENTAGE':
			return cuts(10_000, n);
		case 'BY_AMOUNT':
			return cuts(Math.abs(a), n);
	}
}

const splitInput = (modes: SplitMode[] = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT']) =>
	fc
		.record({
			mode: fc.constantFrom(...modes),
			n: count,
			amount,
			seed: fc.string({ maxLength: 20 })
		})
		.chain(({ mode, n, amount, seed }) =>
			fc
				.record({ ids: ids(n), weights: weightsFor(mode, n, amount) })
				.map(({ ids, weights }): SplitInput => ({
					seed,
					amount,
					splitMode: mode,
					paidFor: ids.map((participant, i) => ({ participant, shares: weights[i] }))
				}))
		);

const apportioned = splitInput(['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE']);

function check(property: fc.IProperty<[SplitInput]> | fc.IPropertyWithHooks<[SplitInput]>) {
	fc.assert(property, { numRuns: RUNS });
}

function pairs(input: SplitInput, owed: Map<string, number>): string[] {
	return input.paidFor
		.map((e) => `${input.splitMode === 'EVENLY' ? 1 : e.shares}:${owed.get(e.participant)}`)
		.sort();
}

describe('properties', () => {
	it('every invariant holds in all modes', () => {
		check(
			fc.property(splitInput(), (input) => {
				expect(violations(input, computeOwed(input))).toEqual([]);
			})
		);
	});

	it('does not depend on entry order', () => {
		fc.assert(
			fc.property(
				splitInput().chain((input) =>
					fc.tuple(
						fc.constant(input),
						fc.shuffledSubarray(input.paidFor, {
							minLength: input.paidFor.length,
							maxLength: input.paidFor.length
						})
					)
				),
				([input, shuffled]) => {
					expect(computeOwed({ ...input, paidFor: shuffled })).toEqual(computeOwed(input));
				}
			),
			{ numRuns: RUNS }
		);
	});

	it('is deterministic', () => {
		check(
			fc.property(splitInput(), (input) => {
				const copy: SplitInput = { ...input, paidFor: input.paidFor.map((e) => ({ ...e })) };
				expect(computeOwed(copy)).toEqual(computeOwed(input));
			})
		);
	});

	it('mirrors a negative amount', () => {
		check(
			fc.property(splitInput(), (input) => {
				const mirrored = computeOwed({ ...input, amount: -input.amount });
				const expected = new Map([...computeOwed(input)].map(([k, v]) => [k, v === 0 ? 0 : -v]));
				expect(mirrored).toEqual(expected);
			})
		);
	});

	it('is scale invariant', () => {
		fc.assert(
			fc.property(apportioned, fc.integer({ min: 2, max: 1000 }), (input, k) => {
				const total = input.paidFor.reduce((s, e) => s + e.shares, 0);
				fc.pre(total * k <= MAX_TOTAL_WEIGHT);
				const scaled = input.paidFor.map((e) => ({ ...e, shares: e.shares * k }));
				expect(computeOwed({ ...input, paidFor: scaled })).toEqual(computeOwed(input));
			}),
			{ numRuns: RUNS }
		);
	});

	it('only ties depend on ids and seed: the (weight, owed) pairs do not', () => {
		fc.assert(
			fc.property(apportioned, fc.string(), (input, seed) => {
				const renamed: SplitEntry[] = input.paidFor.map((e, i) => ({
					participant: `r${i}`,
					shares: e.shares
				}));
				const other: SplitInput = { ...input, seed, paidFor: renamed.reverse() };
				expect(pairs(other, computeOwed(other))).toEqual(pairs(input, computeOwed(input)));
			}),
			{ numRuns: RUNS }
		);
	});

	it(`matches the BigInt oracle (${ORACLE_RUNS} cases)`, { timeout: 0 }, () => {
		fc.assert(
			fc.property(splitInput(), (input) => {
				expect(computeOwed(input)).toEqual(oracleOwed(input));
			}),
			{ numRuns: ORACLE_RUNS }
		);
	});

	it('distribute matches the oracle', () => {
		fc.assert(
			fc.property(
				amount,
				fc.integer({ min: 0, max: 100 }),
				fc.option(fc.string(), { nil: undefined }),
				(a, n, seed) => {
					expect(distribute(a, n, seed)).toEqual(oracleDistribute(a, n, seed));
				}
			),
			{ numRuns: RUNS }
		);
	});
});
