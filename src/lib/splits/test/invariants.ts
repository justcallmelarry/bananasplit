import { expect } from 'vitest';
import type { SplitInput } from '../engine.js';

/**
 * Every guarantee in docs/splits.md that can be checked from one input and its output, as a list
 * of violations (plain code, so the exhaustive tests can run it a million times).
 */
export function violations(input: SplitInput, owed: Map<string, number>): string[] {
	const found: string[] = [];
	const ids = input.paidFor.map((e) => e.participant).sort();
	if ([...owed.keys()].join('\u0000') !== ids.join('\u0000')) found.push('keys');

	const values = [...owed.values()];
	for (const v of values) {
		if (!Number.isSafeInteger(v)) found.push(`not an integer: ${v}`);
		if (Object.is(v, -0)) found.push('-0');
		if (input.amount >= 0 ? v < 0 : v > 0) found.push(`sign: ${v}`);
	}

	const weights = input.paidFor.map((e) => (input.splitMode === 'EVENLY' ? 1 : e.shares));
	const total = weights.reduce((s, w) => s + w, 0);
	const sum = values.reduce((s, v) => s + v, 0);
	if (sum !== (total === 0 ? 0 : input.amount)) found.push(`sum ${sum}`);

	if (input.splitMode === 'BY_AMOUNT') {
		for (const e of input.paidFor) {
			const stated = input.amount < 0 ? -e.shares || 0 : e.shares;
			if (owed.get(e.participant) !== stated) found.push(`BY_AMOUNT changed ${e.participant}`);
		}
		return found;
	}
	if (total === 0) return found;
	// floor(q) <= owed <= ceil(q) for q = amount * w / total, i.e. |owed * total - amount * w| < total.
	const T = BigInt(total);
	input.paidFor.forEach((e, i) => {
		const diff = BigInt(owed.get(e.participant)!) * T - BigInt(input.amount) * BigInt(weights[i]);
		if (!(diff < T && diff > -T)) found.push(`quota ${e.participant}`);
	});
	if (input.splitMode === 'EVENLY' && values.length > 0) {
		if (Math.max(...values) - Math.min(...values) > 1) found.push('EVENLY spread > 1');
	}
	return found;
}

export function assertInvariants(input: SplitInput, owed: Map<string, number>) {
	expect(violations(input, owed), JSON.stringify(input)).toEqual([]);
}

export function evenly(seed: string, amount: number, count: number): SplitInput {
	return {
		seed,
		amount,
		splitMode: 'EVENLY',
		paidFor: Array.from({ length: count }, (_, i) => ({ participant: `p${i}`, shares: 100 }))
	};
}

export function weighted(
	seed: string,
	amount: number,
	shares: number[],
	splitMode: SplitInput['splitMode'] = 'BY_SHARES'
): SplitInput {
	return {
		seed,
		amount,
		splitMode,
		paidFor: shares.map((s, i) => ({ participant: `p${String(i).padStart(3, '0')}`, shares: s }))
	};
}
