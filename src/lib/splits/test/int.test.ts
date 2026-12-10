import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT, MAX_TOTAL_WEIGHT } from '../engine.js';
import { divMod, negate } from '../int.js';
import { makeRandom } from './corpus.js';

const exact = (x: number, d: number): [number, number] => {
	const [q, r] = [BigInt(x) / BigInt(d), BigInt(x) % BigInt(d)];
	return [Number(q), Number(r)];
};

describe('divMod', () => {
	it('is exact on the extremes of the engine bounds', () => {
		const biggest = Number.MAX_SAFE_INTEGER;
		const cases: [number, number][] = [
			[0, 1],
			[1, 1],
			[MAX_AMOUNT * MAX_TOTAL_WEIGHT, MAX_TOTAL_WEIGHT],
			[MAX_AMOUNT * MAX_TOTAL_WEIGHT, MAX_TOTAL_WEIGHT - 1],
			[MAX_AMOUNT * (MAX_TOTAL_WEIGHT - 1), MAX_TOTAL_WEIGHT],
			[biggest - 1, 1],
			[biggest - 3, 3],
			[biggest - 9_000_000, 9_000_000],
			[biggest - 2, 2],
			[2 ** 52 + 1, 3]
		];
		for (const [x, d] of cases) expect(divMod(x, d), `${x} / ${d}`).toEqual(exact(x, d));
	});

	it('is exact for random values up to 2^53', () => {
		const random = makeRandom(0xd1);
		for (let i = 0; i < 200_000; i++) {
			const d = random.int(1, i % 2 === 0 ? 9_000_000 : 1000);
			const x = Math.min(
				Number.MAX_SAFE_INTEGER - d,
				Math.floor(random.next() * (Number.MAX_SAFE_INTEGER - d))
			);
			expect(divMod(x, d), `${x} / ${d}`).toEqual(exact(x, d));
		}
	});

	it('returns a remainder in [0, d) and a quotient that rebuilds x', () => {
		for (const [x, d] of [
			[10, 3],
			[9, 3],
			[2, 3],
			[0, 7]
		]) {
			const [q, r] = divMod(x, d);
			expect(r).toBeGreaterThanOrEqual(0);
			expect(r).toBeLessThan(d);
			expect(q * d + r).toBe(x);
		}
	});
});

describe('negate', () => {
	it('flips the sign and never returns -0', () => {
		expect(negate(5)).toBe(-5);
		expect(negate(-5)).toBe(5);
		expect(Object.is(negate(0), 0)).toBe(true);
		expect(Object.is(negate(-0), 0)).toBe(true);
	});
});
