import { getBalances } from '../balances.js';
import { normalizeString } from '../format.js';
import type { ExpenseRow } from '../db/types.js';
import { expenseRowToLedger } from '../pb-mappers.js';

/** Rows shown before the sentinel asks for more; the list reveals this many at a time. */
export const PAGE_SIZE = 30;

/** Spliit shows "everyone" instead of the names once at least this many people share an expense. */
const EVERYONE_MIN_PARTICIPANTS = 4;

/**
 * Keeps the expenses whose title contains the query, ignoring case and accents. An empty query
 * keeps everything.
 */
export function searchExpenses<T extends { title: string }>(
	expenses: readonly T[],
	query: string
): T[] {
	const needle = normalizeString(query.trim());
	if (needle === '') return [...expenses];
	return expenses.filter((expense) => normalizeString(expense.title).includes(needle));
}

export type PaidForSummary = {
	/** An income is "received by"; everything else is "paid by". */
	kind: 'paidBy' | 'receivedBy';
	payer: string;
	/** `'everyone'` or the names of who it was paid for, in the participants' order. */
	paidFor: 'everyone' | string[];
};

/**
 * "Paid by X for Y, Z". `participants` is in display order, which also orders the names. Someone
 * who is no longer in the group shows as `unknownName`.
 */
export function summarizePaidFor(
	expense: Pick<ExpenseRow, 'amount' | 'paid_by' | 'paid_for'>,
	participants: readonly { id: string; name: string }[],
	unknownName = '?'
): PaidForSummary {
	const nameOf = (id: string) => participants.find((p) => p.id === id)?.name ?? unknownName;
	const paidForIds = new Set(expense.paid_for.map((row) => row.participant));
	const everyone =
		expense.paid_for.length === participants.length &&
		participants.length >= EVERYONE_MIN_PARTICIPANTS;

	const names = participants.filter((p) => paidForIds.has(p.id)).map((p) => p.name);
	for (const id of paidForIds) {
		if (!participants.some((p) => p.id === id)) names.push(unknownName);
	}

	return {
		kind: expense.amount > 0 ? 'paidBy' : 'receivedBy',
		payer: nameOf(expense.paid_by),
		paidFor: everyone ? 'everyone' : names
	};
}

export type ExpenseShare = { paid: number; paidFor: number; total: number };

/** What one expense does to a participant's balance, or null when they are not part of it. */
export function expenseBalanceFor(
	expense: Pick<ExpenseRow, 'id' | 'amount' | 'paid_by' | 'paid_for'>,
	participantId: string
): ExpenseShare | null {
	const balances = getBalances([expenseRowToLedger(expense)]);
	return Object.hasOwn(balances, participantId) ? balances[participantId] : null;
}

/** Number of attached documents per expense id. */
export function countDocuments(documents: readonly { expense: string }[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const { expense } of documents) {
		if (expense) counts.set(expense, (counts.get(expense) ?? 0) + 1);
	}
	return counts;
}
