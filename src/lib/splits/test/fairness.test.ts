import { describe, expect, it } from 'vitest';
import { computeOwed } from '../index.js';
import { makeRandom, PARTICIPANT_POOL } from './corpus.js';

/**
 * Statistical fairness of who receives the leftover units (bananasplit#59). For each group size,
 * EXPENSES seeded random expenses with equal weights are split. A participant receives an extra
 * unit with probability r/n when r units are left over, so over the run their count is a sum of
 * independent Bernoulli variables with a known mean and variance. Every participant must stay
 * within SIGMAS standard deviations of that expectation, and the count must show no trend over
 * the participant's position in the input, in the sorted id order, or by id (first character).
 *
 * The run is deterministic, so a failure is a real bias, not a flaky draw. At 5 sigma a fair
 * engine would fail one comparison in ~1.7 million; there are about 400 per run.
 */
const EXPENSES = 20_000;
const SIGMAS = 5;
const SIZES = Array.from({ length: 19 }, (_, i) => i + 2);

const sequentialIds = (n: number) =>
	Array.from({ length: n }, (_, i) => `participant${String(i).padStart(4, '0')}`);
const randomLookingIds = (n: number) => [...PARTICIPANT_POOL].sort().slice(0, n);

const idSets = { sequential: sequentialIds, 'random-looking': randomLookingIds };

type Tally = { counts: number[]; expected: number[]; variance: number[] };

function simulate(ids: string[], inputOrder: string[], random: ReturnType<typeof makeRandom>) {
	const n = ids.length;
	const sorted = [...ids].sort();
	const tally: Tally = {
		counts: new Array(n).fill(0),
		expected: new Array(n).fill(0),
		variance: new Array(n).fill(0)
	};
	for (let e = 0; e < EXPENSES; e++) {
		const leftover = random.int(1, n - 1);
		const base = random.int(0, 5000);
		const owed = computeOwed({
			seed: random.id(),
			amount: base * n + leftover,
			splitMode: 'EVENLY',
			paidFor: inputOrder.map((participant) => ({ participant, shares: 100 }))
		});
		const p = leftover / n;
		sorted.forEach((id, i) => {
			if (owed.get(id)! > base) tally.counts[i]++;
			tally.expected[i] += p;
			tally.variance[i] += p * (1 - p);
		});
	}
	return { tally, sorted };
}

const z = (count: number, expected: number, variance: number) =>
	(count - expected) / Math.sqrt(variance);

describe.each(Object.entries(idSets))('leftover units with %s ids', (_name, makeIds) => {
	it.each(SIZES)('are shared fairly between %i participants', (n) => {
		const ids = makeIds(n);
		const random = makeRandom(0xfa1a + n);
		const reversed = [...ids].reverse();
		const { tally, sorted } = simulate(ids, reversed, random);

		tally.counts.forEach((count, i) => {
			const score = z(count, tally.expected[i], tally.variance[i]);
			expect(
				Math.abs(score),
				`${sorted[i]} got ${count}, expected ${tally.expected[i].toFixed(1)}`
			).toBeLessThan(SIGMAS);
		});

		// Σ w_i * count_i with Σ w_i = 0 has variance Σ w_i² * v when every participant has the same variance v.
		const mean = (n - 1) / 2;
		const weights = tally.counts.map((_, i) => i - mean);
		const trend = weights.reduce((sum, w, i) => sum + w * (tally.counts[i] - tally.expected[i]), 0);
		const trendVariance = weights.reduce((sum, w, i) => sum + w * w * tally.variance[i], 0);
		expect(Math.abs(trend / Math.sqrt(trendVariance)), 'trend over sorted id order').toBeLessThan(
			SIGMAS
		);
	});
});

describe('leftover units and the order of the input', () => {
	it.each([2, 3, 7, 13, 20])('do not depend on where a participant sits (n = %i)', (n) => {
		const ids = sequentialIds(n);
		const random = makeRandom(0x0de2 + n);
		for (let e = 0; e < 2_000; e++) {
			const input = {
				seed: random.id(),
				amount: random.int(-100_000, 100_000),
				splitMode: 'EVENLY' as const,
				paidFor: ids.map((participant) => ({ participant, shares: 100 }))
			};
			const shuffled = { ...input, paidFor: random.shuffle(input.paidFor) };
			expect([...computeOwed(shuffled)]).toEqual([...computeOwed(input)]);
		}
	});
});
