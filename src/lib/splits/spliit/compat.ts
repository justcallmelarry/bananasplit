import type { SplitMode } from '../../types.js';

/**
 * Spliit's own split, for importing its exports (bananasplit#45) and for nothing else: the normal
 * write path never calls it. Spliit does not store what each person owes, it recomputes it from
 * the expense on every read, so an import has to reproduce that to the unit for the balances to
 * come out as Spliit showed them. The engine (`../engine.ts`) breaks ties differently and would
 * be a cent off on some uneven splits.
 *
 * This is a literal port of `getExpenseShares` and its `apportion` from spliit-app/spliit
 * (`src/lib/shares.ts`, MIT), floating point included: the products it forms can pass 2^53 for
 * huge BY_AMOUNT expenses, and the port must round exactly as Spliit did. That is why it lives
 * in its own folder, outside the integer-only rules the engine's source guard enforces.
 */

export type SpliitShareInput = {
	/** The Spliit expense id, which seeds which participant is offered the leftover unit. */
	id?: string | null;
	/** Minor units; negative for an income. */
	amount: number;
	splitMode: SplitMode;
	paidFor: { participantId: string; shares: number }[];
};

/** FNV-1a (32 bit) over the UTF-16 code units, as Spliit's `hashString`. */
function hashString(value: string): number {
	let hash = 0x811c9dc5;
	for (let i = 0; i < value.length; i++) {
		hash ^= value.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

function apportion(
	amount: number,
	shares: number[],
	totalShares: number,
	offset: number
): number[] {
	const count = shares.length;
	if (count === 0) return [];
	if (totalShares === 0) return shares.map(() => 0);

	const amounts: number[] = [];
	const remainders: { index: number; remainder: number }[] = [];
	let distributed = 0;

	shares.forEach((share, index) => {
		const exact = amount * share;
		const base = Math.floor(exact / totalShares);
		amounts.push(base);
		distributed += base;
		remainders.push({ index, remainder: exact - base * totalShares });
	});

	const remaining = amount - distributed;
	if (remaining === 0) return amounts;

	remainders.sort((a, b) => {
		if (a.remainder !== b.remainder) return b.remainder - a.remainder;
		const rotate = (index: number) => (index - offset + count) % count;
		return rotate(a.index) - rotate(b.index);
	});
	for (let i = 0; i < remaining; i++) {
		amounts[remainders[i].index] += 1;
	}
	return amounts;
}

/**
 * What each participant owes of the expense, as Spliit computes it: the share per participant id,
 * which covers the whole amount whatever the split mode (BY_PERCENTAGE and BY_AMOUNT weights are
 * taken as ratios). Unlike the engine, a sum that does not come out is possible for absurd inputs
 * and is for the caller to check.
 */
export function spliitShares(expense: SpliitShareInput): Map<string, number> {
	const paidFors = [...expense.paidFor].sort((a, b) =>
		a.participantId < b.participantId ? -1 : 1
	);
	const shares =
		expense.splitMode === 'EVENLY' ? paidFors.map(() => 1) : paidFors.map(({ shares }) => shares);
	const totalShares = shares.reduce((sum, share) => sum + share, 0);
	const offset = expense.id && paidFors.length > 0 ? hashString(expense.id) % paidFors.length : 0;
	const amounts = apportion(expense.amount, shares, totalShares, offset);
	return new Map(paidFors.map(({ participantId }, index) => [participantId, amounts[index]]));
}
