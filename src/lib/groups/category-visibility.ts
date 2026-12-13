import type { CategoryRow } from '../db/types.js';
import type { HistoryExpense } from './category-suggestion.js';

/** The category every group offers and none can hide. */
export const ALWAYS_SHOWN_KEY = 'uncategorized.general';

/**
 * The categories to offer when choosing one: all but the group's hidden ones, except those in
 * `keep` (the one an expense already has, so editing an old expense never loses it from the list).
 */
export function visibleCategories<T extends Pick<CategoryRow, 'id' | 'key'>>(
	categories: readonly T[],
	hidden: readonly string[],
	keep: readonly string[] = []
): T[] {
	if (hidden.length === 0) return [...categories];
	const gone = new Set(hidden.filter((id) => !keep.includes(id)));
	return categories.filter(
		(category) => category.key === ALWAYS_SHOWN_KEY || !gone.has(category.id)
	);
}

/**
 * Earlier expenses as evidence for suggesting and ranking categories, without those in a hidden
 * category, so a hidden one is never suggested or listed among the frequent ones.
 */
export function visibleHistory<T extends Pick<HistoryExpense, 'category'>>(
	history: readonly T[],
	hidden: readonly string[],
	keep: readonly string[] = []
): T[] {
	if (hidden.length === 0) return [...history];
	const gone = new Set(hidden.filter((id) => !keep.includes(id)));
	return history.filter((expense) => !gone.has(expense.category));
}
