import type { Currency } from '../currency.js';
import type { ExpenseRow } from '../db/types.js';
import { formatMoney, type MoneyFormatOptions } from '../money.js';
import { diffExpenses, type DiffField } from './diff.js';

export const FIELD_LABELS: Record<DiffField, string> = {
	title: 'Title',
	expense_date: 'Date',
	amount: 'Amount',
	category: 'Category',
	paid_by: 'Paid by',
	is_reimbursement: 'Reimbursement',
	split_mode: 'Split',
	paid_for: 'Paid for',
	notes: 'Notes'
};

const SPLIT_LABELS: Record<ExpenseRow['split_mode'], string> = {
	EVENLY: 'Evenly',
	BY_SHARES: 'By shares',
	BY_PERCENTAGE: 'By percentage',
	BY_AMOUNT: 'By amount'
};

export type ConflictLookup = {
	currency: Currency;
	money?: MoneyFormatOptions;
	participants: ReadonlyMap<string, string>;
	categories: ReadonlyMap<string, string>;
};

export type ConflictRow = {
	field: DiffField;
	label: string;
	mine: string;
	theirs: string;
	changed: boolean;
};

function show(field: DiffField, row: ExpenseRow, lookup: ConflictLookup): string {
	switch (field) {
		case 'amount':
			return formatMoney(row.amount, lookup.currency, lookup.money);
		case 'category':
			return lookup.categories.get(row.category) ?? '';
		case 'paid_by':
			return lookup.participants.get(row.paid_by) ?? '';
		case 'is_reimbursement':
			return row.is_reimbursement ? 'Yes' : 'No';
		case 'split_mode':
			return SPLIT_LABELS[row.split_mode];
		case 'paid_for':
			return [...row.paid_for]
				.sort((a, b) => (a.participant < b.participant ? -1 : 1))
				.map(
					(p) =>
						`${lookup.participants.get(p.participant) ?? ''}: ${formatMoney(p.amount, lookup.currency, lookup.money)}`
				)
				.join(', ');
		default:
			return String(row[field] ?? '');
	}
}

/** The conflict as rows of text for the side-by-side view, changed fields first. */
export function conflictRows(
	mine: ExpenseRow,
	theirs: ExpenseRow,
	lookup: ConflictLookup
): ConflictRow[] {
	const rows = diffExpenses(mine, theirs).map(({ field, changed }) => ({
		field,
		label: FIELD_LABELS[field],
		mine: show(field, mine, lookup),
		theirs: show(field, theirs, lookup),
		changed
	}));
	return [...rows.filter((r) => r.changed), ...rows.filter((r) => !r.changed)];
}
