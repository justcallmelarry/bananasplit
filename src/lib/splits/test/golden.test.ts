import { describe, expect, it } from 'vitest';
import { computeOwed, distribute, SPLIT_ENGINE_VERSION, type SplitInput } from '../index.js';
import golden from './splits.golden.json';
import { assertInvariants } from './invariants.js';
import { oracleDistribute, oracleOwed } from './oracle.js';

describe(`golden fixtures (${golden.version})`, () => {
	it('match the engine version', () => {
		expect(golden.version).toBe(SPLIT_ENGINE_VERSION);
	});

	it.each(golden.computeOwed)('$name', ({ input, owed }) => {
		const split = input as SplitInput;
		const result = computeOwed(split);
		expect(Object.fromEntries(result)).toEqual(owed);
		expect(result).toEqual(oracleOwed(split));
		assertInvariants(split, result);
	});

	it.each(golden.distribute)(
		'distribute $amount over $count',
		({ amount, count, parts, ...rest }) => {
			const seed = 'seed' in rest ? (rest.seed as string) : undefined;
			expect(distribute(amount, count, seed)).toEqual(parts);
			expect(oracleDistribute(amount, count, seed)).toEqual(parts);
		}
	);
});
