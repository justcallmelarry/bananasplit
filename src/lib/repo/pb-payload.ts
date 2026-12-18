import type { ExpenseFormValues } from '../schemas.js';

/**
 * The body of the expense write routes (docs/api.md) from the form's output. The form speaks
 * `recurrenceRule` and `recurrenceEndDate` and carries `saveDefaultSplittingOptions`; the route
 * wants `recurrence: { rule, endDate }` (the form always says how a series ends, bananasplit#164,
 * with null for never) and has
 * no use for the flag. `id` is the client-minted record id of a new expense and `baseRev` the
 * revision an edit was based on.
 */
export function expensePayload(values: ExpenseFormValues, id?: string, baseRev?: number) {
	const { recurrenceRule, recurrenceEndDate, saveDefaultSplittingOptions: _save, ...rest } = values;
	return {
		...rest,
		...(id ? { id } : {}),
		...(baseRev === undefined ? {} : { baseRev }),
		recurrence:
			recurrenceRule === 'NONE'
				? null
				: { rule: recurrenceRule, endDate: recurrenceEndDate || null }
	};
}
