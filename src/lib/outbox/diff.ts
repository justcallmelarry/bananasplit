import type { ExpenseRow } from '../db/types.js';

export const DIFF_FIELDS = [
	'title',
	'expense_date',
	'amount',
	'category',
	'paid_by',
	'is_reimbursement',
	'split_mode',
	'paid_for',
	'notes'
] as const;

export type DiffField = (typeof DIFF_FIELDS)[number];

export type FieldDiff = {
	field: DiffField;
	mine: ExpenseRow[DiffField];
	theirs: ExpenseRow[DiffField];
	changed: boolean;
};

/** Who owes what, in a fixed order, so two equal splits compare equal. */
const split = (row: ExpenseRow) =>
	row.paid_for
		.map(({ participant, amount }) => ({ participant, amount }))
		.sort((a, b) => (a.participant < b.participant ? -1 : 1));

/** My version of an expense next to the server's, field by field, with the differing ones flagged. */
export function diffExpenses(mine: ExpenseRow, theirs: ExpenseRow): FieldDiff[] {
	return DIFF_FIELDS.map((field) => {
		const a = field === 'paid_for' ? split(mine) : mine[field];
		const b = field === 'paid_for' ? split(theirs) : theirs[field];
		return {
			field,
			mine: mine[field],
			theirs: theirs[field],
			changed: JSON.stringify(a) !== JSON.stringify(b)
		};
	});
}
