import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { getSuggestedReimbursements, type Balances, type Reimbursement } from './balances.js';

/**
 * Spike for bananasplit#52: minimum-transfer settle-up by partitioning the non-zero balances into
 * the maximum number of zero-sum groups (bitmask DP over 2^n subsets). The result is recorded in
 * docs/splits.md; the greedy in balances.ts stays.
 */
export function maxZeroSumGroups(values: readonly number[]): { groups: number; dp: Uint8Array } {
	const n = values.length;
	const size = 1 << n;
	const sums = new Float64Array(size);
	const dp = new Uint8Array(size);
	for (let mask = 1; mask < size; mask++) {
		const low = mask & -mask;
		sums[mask] = sums[mask ^ low] + values[31 - Math.clz32(low)];
		let best = 0;
		for (let rest = mask; rest !== 0; rest &= rest - 1) {
			const candidate = dp[mask ^ (rest & -rest)];
			if (candidate > best) best = candidate;
		}
		dp[mask] = best + (sums[mask] === 0 ? 1 : 0);
	}
	return { groups: dp[size - 1], dp };
}

/** The deterministic partition: repeatedly peel off the zero-sum group containing the lowest id. */
export function minTransferSuggestions(balances: Balances): Reimbursement[] {
	const ids = Object.keys(balances)
		.filter((id) => balances[id].total !== 0)
		.sort();
	const values = ids.map((id) => balances[id].total);
	const { dp } = maxZeroSumGroups(values);

	const out: Reimbursement[] = [];
	let remaining = (1 << ids.length) - 1;
	while (remaining !== 0) {
		const target = dp[remaining];
		const lowest = remaining & -remaining;
		let group = 0;
		for (let sub = remaining; sub !== 0; sub = (sub - 1) & remaining) {
			if ((sub & lowest) === 0 || dp[remaining ^ sub] !== target - 1) continue;
			let sum = 0;
			for (let i = 0; i < ids.length; i++) if (sub & (1 << i)) sum += values[i];
			if (sum === 0) {
				group = sub;
				break;
			}
		}
		const members: Balances = {};
		ids.forEach((id, i) => {
			if (group & (1 << i)) members[id] = balances[id];
		});
		out.push(...getSuggestedReimbursements(members));
		remaining ^= group;
	}
	return out;
}

const balancesOf = (totals: number[]): Balances =>
	Object.fromEntries(
		totals.map((total, i) => [`p${String(i).padStart(2, '0')}`, { paid: 0, paidFor: 0, total }])
	);

const zeroSumTotals = (n: number) =>
	fc
		.array(fc.integer({ min: -30, max: 30 }), { minLength: n - 1, maxLength: n - 1 })
		.map((xs) => [...xs, -xs.reduce((a, b) => a + b, 0)]);

describe('minimum-transfer spike', () => {
	it('never needs more transfers than the greedy', () => {
		fc.assert(
			fc.property(fc.integer({ min: 2, max: 12 }).chain(zeroSumTotals), (totals) => {
				const balances = balancesOf(totals);
				expect(minTransferSuggestions(balances).length).toBeLessThanOrEqual(
					getSuggestedReimbursements(balances).length
				);
			}),
			{ numRuns: 300 }
		);
	});

	it('can need fewer transfers than the greedy', () => {
		const balances = balancesOf([-1, 23, -25, -30, 25, 2, -3, 9]);
		expect([
			getSuggestedReimbursements(balances).length,
			minTransferSuggestions(balances).length
		]).toEqual([7, 6]);
	});

	it('does not keep the other suggestions when one is booked', () => {
		const balances = balancesOf([-12, 24, -19, -23, -19, 49]);
		const before = minTransferSuggestions(balances);
		expect(before).toHaveLength(5);

		const booked = { from: 'p03', to: 'p01', amount: 5 };
		expect(before).toContainEqual(booked);
		const next: Balances = structuredClone(balances);
		next.p03.total += booked.amount;
		next.p01.total -= booked.amount;
		const after = minTransferSuggestions(next);

		const key = (r: Reimbursement[]) =>
			r
				.map((x) => JSON.stringify(x))
				.sort()
				.join();
		expect(key(after)).not.toBe(key(before.filter((r) => r !== booked)));

		const greedyBefore = getSuggestedReimbursements(balances);
		const greedyNext: Balances = structuredClone(balances);
		const first = greedyBefore[0];
		greedyNext[first.from].total += first.amount;
		greedyNext[first.to].total -= first.amount;
		expect(getSuggestedReimbursements(greedyNext)).toEqual(greedyBefore.slice(1));
	});

	it('runs n = 20 in a few milliseconds', () => {
		const totals = Array.from({ length: 19 }, (_, i) => (i % 2 === 0 ? 7 + i : -(5 + i)));
		totals.push(-totals.reduce((a, b) => a + b, 0));
		const started = performance.now();
		minTransferSuggestions(balancesOf(totals));
		expect(performance.now() - started).toBeLessThan(250);
	});
});
