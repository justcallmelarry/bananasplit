import { newestFirst, recencyStamp, type HistoryExpense } from './category-suggestion.js';

/** How many categories the picker puts at the top. */
export const FREQUENT_LIMIT = 5;
/** Fewer categorised expenses than this say nothing about what the group uses. */
export const FREQUENT_MINIMUM = 3;
/** Every this-many expenses back in time count half as much, so a changed habit takes over. */
const RECENCY_HALF_LIFE = 20;

/**
 * The categories a group uses most, best first, from its earlier expenses (the same evidence as
 * the category suggestion: reimbursements and uncategorised expenses do not count). Each expense
 * counts for less the further back it is. Equal scores go to the more used category, then to the
 * one used most recently. Empty while the group has fewer than `FREQUENT_MINIMUM` such expenses.
 */
export function frequentCategories(
	history: readonly HistoryExpense[],
	limit = FREQUENT_LIMIT
): string[] {
	const counted = history
		.map((expense, position) => ({
			category: expense.category,
			at: recencyStamp(expense),
			position,
			expense
		}))
		.filter(({ expense }) => !expense.is_reimbursement && expense.category !== '')
		.sort(newestFirst);
	if (counted.length < FREQUENT_MINIMUM) return [];

	const scores = new Map<string, { score: number; uses: number; newest: number }>();
	counted.forEach(({ category }, rank) => {
		const entry = scores.get(category) ?? { score: 0, uses: 0, newest: rank };
		entry.score += 0.5 ** (rank / RECENCY_HALF_LIFE);
		entry.uses += 1;
		scores.set(category, entry);
	});
	return [...scores]
		.sort(
			([a, x], [b, y]) =>
				y.score - x.score || y.uses - x.uses || x.newest - y.newest || a.localeCompare(b)
		)
		.slice(0, limit)
		.map(([category]) => category);
}
