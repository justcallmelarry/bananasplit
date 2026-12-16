import type { ExpenseRow } from '../db/types.js';

export type ShareLine = {
	participant: string;
	/** Null for someone who is no longer in the group. */
	name: string | null;
	/** The owed amount in minor units. */
	amount: number;
	/**
	 * The stored weight, shares or percent x 100 (docs/splits.md); null when the split is even or
	 * by amount, where the amount says it all.
	 */
	weight: number | null;
};

/** One line per person the expense was for, in the group's display order, unknown people last. */
export function shareLines(
	expense: Pick<ExpenseRow, 'split_mode' | 'paid_for'>,
	participants: readonly { id: string; name: string }[]
): ShareLine[] {
	const order = new Map(participants.map((p, index) => [p.id, index]));
	const names = new Map(participants.map((p) => [p.id, p.name]));
	const weighted = expense.split_mode === 'BY_SHARES' || expense.split_mode === 'BY_PERCENTAGE';
	return expense.paid_for
		.map((row) => ({
			participant: row.participant,
			name: names.get(row.participant) ?? null,
			amount: row.amount,
			weight: weighted ? row.shares : null
		}))
		.sort(
			(a, b) =>
				(order.get(a.participant) ?? Infinity) - (order.get(b.participant) ?? Infinity) ||
				a.participant.localeCompare(b.participant)
		);
}
