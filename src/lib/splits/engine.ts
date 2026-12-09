import { EXPENSE_PAID_FOR, MAX_AMOUNT_MINOR, PERCENT_TOTAL } from '../rules.js';
import { SPLIT_MODES, type SplitMode } from '../types.js';
import { SplitError } from './errors.js';
import { tiePriority } from './hash.js';
import { divMod, negate } from './int.js';

/** Largest |amount| in minor units. */
export const MAX_AMOUNT = MAX_AMOUNT_MINOR;
/**
 * Largest sum of weights. MAX_AMOUNT * MAX_TOTAL_WEIGHT + MAX_TOTAL_WEIGHT < 2^53, so every
 * intermediate of `apportion` is a safe integer. 9,000,000 is 90,000 shares, or 900 % in basis
 * points.
 */
export const MAX_TOTAL_WEIGHT = 9_000_000;
/** Most participants in one split. */
export const MAX_PARTICIPANTS = EXPENSE_PAID_FOR.max;

export type SplitEntry = { participant: string; shares: number };

export type SplitInput = {
	/** Seeds the tie-break; the expense id, minted by the client before saving. */
	seed: string;
	/** Minor units; negative for an income. */
	amount: number;
	splitMode: SplitMode;
	/**
	 * Stored weights: EVENLY ignores them, BY_SHARES and BY_PERCENTAGE use them as ratios,
	 * BY_AMOUNT takes them as the owed magnitudes in minor units.
	 */
	paidFor: SplitEntry[];
};

/**
 * Hamilton (largest remainder) apportionment of |amount| over `weights`, mirrored for a negative
 * amount. Each result is the floor or ceil of its exact quota and they sum to `amount`. Leftover
 * units go to the largest remainders; equal remainders prefer the larger weight, then the lower
 * `compareTies` order.
 */
function apportion(
	amount: number,
	weights: number[],
	compareTies: (a: number, b: number) => number
): number[] {
	let total = 0;
	for (const w of weights) total += w;
	if (total === 0) return weights.map(() => 0);

	const magnitude = amount < 0 ? -amount : amount;
	const owed: number[] = [];
	const remainders: number[] = [];
	let distributed = 0;
	for (const w of weights) {
		const [q, r] = divMod(magnitude * w, total);
		owed.push(q);
		remainders.push(r);
		distributed += q;
	}

	const leftover = magnitude - distributed;
	if (leftover > 0) {
		const order = weights.map((_, i) => i);
		order.sort(
			(a, b) => remainders[b] - remainders[a] || weights[b] - weights[a] || compareTies(a, b)
		);
		for (let i = 0; i < leftover; i++) owed[order[i]] += 1;
	}
	return amount < 0 ? owed.map(negate) : owed;
}

/** Returns the amount with -0 normalized to 0. */
function checkAmount(amount: number): number {
	if (!Number.isSafeInteger(amount)) {
		throw new SplitError('invalid-amount', `amount must be an integer, got ${amount}`);
	}
	if (amount > MAX_AMOUNT || amount < -MAX_AMOUNT) {
		throw new SplitError('amount-out-of-range', `|amount| must be <= ${MAX_AMOUNT}`);
	}
	return amount === 0 ? 0 : amount;
}

function checkCount(count: number) {
	if (!Number.isSafeInteger(count) || count < 0 || count > MAX_PARTICIPANTS) {
		throw new SplitError('invalid-count', `count must be 0..${MAX_PARTICIPANTS}, got ${count}`);
	}
}

/** Returns the sum, at most `limit`; `onExceed` throws once the running sum passes it. */
function sumWeights(weights: number[], limit: number, onExceed: () => never): number {
	let total = 0;
	for (const w of weights) {
		if (!Number.isSafeInteger(w) || w < 0) {
			throw new SplitError('invalid-weight', `shares must be integers >= 0, got ${w}`);
		}
		total += w;
		if (total > limit) onExceed();
	}
	return total;
}

function compareIds(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Each participant's owed amount in minor units, keyed by participant id in id order.
 *
 * Guarantees (see docs/splits.md): the values sum to `amount` exactly, unless every weight is 0
 * (then all are 0); each is the floor or ceil of its quota and has the sign of `amount`; BY_AMOUNT
 * returns the stated amounts; the result does not depend on entry order; ties between equal
 * weights are decided by `tiePriority(seed, participant)`.
 *
 * @throws SplitError for input outside the bounds, duplicate participants, or BY_AMOUNT shares
 * whose sum is not |amount|.
 */
export function computeOwed(input: SplitInput): Map<string, number> {
	const { seed, splitMode, paidFor } = input;
	if (!SPLIT_MODES.includes(splitMode)) {
		throw new SplitError('invalid-split-mode', `unknown split mode ${String(splitMode)}`);
	}
	const amount = checkAmount(input.amount);
	checkCount(paidFor.length);

	const entries = [...paidFor].sort((a, b) => compareIds(a.participant, b.participant));
	for (let i = 1; i < entries.length; i++) {
		if (entries[i].participant === entries[i - 1].participant) {
			throw new SplitError('duplicate-participant', `${entries[i].participant} appears twice`);
		}
	}
	const ids = entries.map((e) => e.participant);
	const weights = splitMode === 'EVENLY' ? entries.map(() => 1) : entries.map((e) => e.shares);

	let owed: number[];
	if (splitMode === 'BY_AMOUNT') {
		const magnitude = amount < 0 ? -amount : amount;
		const mismatch = (): never => {
			throw new SplitError('amount-mismatch', `shares must sum to ${magnitude}`);
		};
		if (sumWeights(weights, magnitude, mismatch) !== magnitude) mismatch();
		owed = amount < 0 ? weights.map(negate) : weights;
	} else {
		sumWeights(weights, MAX_TOTAL_WEIGHT, () => {
			throw new SplitError(
				'total-weight-out-of-range',
				`total shares must be <= ${MAX_TOTAL_WEIGHT}`
			);
		});
		const priorities = ids.map((id) => tiePriority(seed, id));
		owed = apportion(
			amount,
			weights,
			(a, b) => priorities[a] - priorities[b] || compareIds(ids[a], ids[b])
		);
	}
	return new Map(ids.map((id, i) => [id, owed[i]]));
}

/**
 * Splits `amount` into `count` near-equal parts (max - min <= 1) summing to `amount`. With a seed
 * the extra units go to the positions with the lowest `tiePriority(seed, String(index))`; without
 * one, to the first positions.
 */
export function distribute(amount: number, count: number, seed?: string): number[] {
	amount = checkAmount(amount);
	checkCount(count);
	const weights = Array.from({ length: count }, () => 1);
	if (seed === undefined) return apportion(amount, weights, (a, b) => a - b);
	const priorities = weights.map((_, i) => tiePriority(seed, String(i)));
	return apportion(amount, weights, (a, b) => priorities[a] - priorities[b] || a - b);
}

/** BY_PERCENTAGE weights for an even split, summing to exactly 10000: 3 -> 3334, 3333, 3333. */
export function evenPercentages(count: number): number[] {
	return distribute(PERCENT_TOTAL, count);
}

/** Bump when any output changes; stored outputs are then a migration question (docs/splits.md). */
export const SPLIT_ENGINE_VERSION = 'engine v1';
