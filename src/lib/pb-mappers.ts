import type { LedgerExpense } from './balances.js';

export type PaidForRecord = { participant: string; amount: number };

export type ExpenseRecord = {
	id: string;
	amount: number;
	paid_by: string;
	expand?: { expense_paid_for_via_expense?: PaidForRecord[] };
};

/** An `expenses` record fetched with `expand: 'expense_paid_for_via_expense'`. */
export function expenseToLedger(record: ExpenseRecord): LedgerExpense {
	const rows = record.expand?.expense_paid_for_via_expense;
	if (!rows) {
		throw new Error(`Expense ${record.id} was fetched without expense_paid_for_via_expense`);
	}
	return {
		id: record.id,
		amount: record.amount,
		paidBy: record.paid_by,
		owed: rows.map(({ participant, amount }) => ({ participantId: participant, amount }))
	};
}

export function expensesToLedger(records: readonly ExpenseRecord[]): LedgerExpense[] {
	return records.map(expenseToLedger);
}
