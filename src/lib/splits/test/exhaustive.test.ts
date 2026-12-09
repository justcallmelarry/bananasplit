import { describe, expect, it } from 'vitest';
import { computeOwed, distribute } from '../index.js';
import { evenly, violations, weighted } from './invariants.js';
import { oracleDistribute, oracleOwed } from './oracle.js';

const AMOUNTS = Array.from({ length: 4001 }, (_, i) => i - 2000);

function sameMap(a: Map<string, number>, b: Map<string, number>) {
	if (a.size !== b.size) return false;
	for (const [k, v] of a) if (!Object.is(b.get(k), v)) return false;
	return true;
}

/** All vectors of length n over `values`. */
function vectors(values: number[], n: number): number[][] {
	if (n === 0) return [[]];
	return vectors(values, n - 1).flatMap((v) => values.map((x) => [...v, x]));
}

describe('exhaustive small space', { timeout: 60_000 }, () => {
	it('EVENLY: every amount in [-2000, 2000] x every n in 1..20', () => {
		const failures: string[] = [];
		for (let n = 1; n <= 20; n++) {
			for (const amount of AMOUNTS) {
				const input = evenly(`e${amount}`, amount, n);
				const owed = computeOwed(input);
				const found = violations(input, owed);
				if (!sameMap(owed, oracleOwed(input))) found.push('differs from oracle');
				if (found.length) failures.push(`${n} ${amount}: ${found.join(', ')}`);
			}
		}
		expect(failures.slice(0, 10)).toEqual([]);
	});

	it('distribute: every amount in [-2000, 2000] x every n in 0..20, with and without a seed', () => {
		const failures: string[] = [];
		for (let n = 0; n <= 20; n++) {
			for (const amount of AMOUNTS) {
				for (const seed of [undefined, `s${amount}`]) {
					const parts = distribute(amount, n, seed);
					const expected = oracleDistribute(amount, n, seed);
					if (parts.join() !== expected.join()) failures.push(`${n} ${amount} ${seed}`);
				}
			}
		}
		expect(failures.slice(0, 10)).toEqual([]);
	});

	const weightSets = [
		...[2, 3].flatMap((n) => vectors([100, 150, 200, 300, 1000], n)),
		...vectors([100, 200, 300], 4),
		...vectors([1, 3333, 3334], 3)
	];

	it(`BY_SHARES: ${weightSets.length} weight vectors x every amount in [-2000, 2000]`, () => {
		const failures: string[] = [];
		weightSets.forEach((weights, w) => {
			for (const amount of AMOUNTS) {
				const input = weighted(`w${w}a${amount}`, amount, weights);
				const owed = computeOwed(input);
				const found = violations(input, owed);
				if (amount % 7 === 0 && !sameMap(owed, oracleOwed(input)))
					found.push('differs from oracle');
				if (found.length) failures.push(`${weights} ${amount}: ${found.join(', ')}`);
			}
		});
		expect(failures.slice(0, 10)).toEqual([]);
	});
});
