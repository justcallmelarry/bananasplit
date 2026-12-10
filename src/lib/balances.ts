export type LedgerExpense = {
	id: string;
	/** Minor units; negative for an income. Reimbursements are ordinary expenses. */
	amount: number;
	paidBy: string;
	/** Stored owed amounts (`expense_paid_for.amount`); they sum to `amount`. */
	owed: { participantId: string; amount: number }[];
};

export type Balance = { paid: number; paidFor: number; total: number };
export type Balances = Record<string, Balance>;

export type Reimbursement = { from: string; to: string; amount: number };

function assertLedgerExpense(expense: LedgerExpense): void {
	let owedSum = 0;
	for (const { participantId, amount } of expense.owed) {
		if (!Number.isSafeInteger(amount)) {
			throw new Error(`Expense ${expense.id}: owed amount of ${participantId} is not an integer`);
		}
		owedSum += amount;
	}
	if (!Number.isSafeInteger(expense.amount)) {
		throw new Error(`Expense ${expense.id}: amount is not an integer`);
	}
	if (owedSum !== expense.amount) {
		throw new Error(`Expense ${expense.id}: owed amounts sum to ${owedSum}, not ${expense.amount}`);
	}
}

function assertBalancesSumToZero(balances: Balances): void {
	let sum = 0;
	for (const id in balances) sum += balances[id].total;
	if (sum !== 0) throw new Error(`Balances sum to ${sum}, not 0`);
}

/**
 * Sums stored amounts per participant; shares are never recomputed. In dev builds a ledger that
 * is not integer-valued or whose owed amounts do not add up to the expense throws.
 */
export function getBalances(expenses: readonly LedgerExpense[]): Balances {
	const balances: Balances = {};
	const entry = (id: string) => (balances[id] ??= { paid: 0, paidFor: 0, total: 0 });

	for (const expense of expenses) {
		if (import.meta.env.DEV) assertLedgerExpense(expense);
		entry(expense.paidBy).paid += expense.amount;
		for (const { participantId, amount } of expense.owed) entry(participantId).paidFor += amount;
	}

	for (const id in balances) {
		const balance = balances[id];
		// `+ 0` turns a negative zero into 0
		balance.paid += 0;
		balance.paidFor += 0;
		balance.total = balance.paid - balance.paidFor + 0;
	}

	if (import.meta.env.DEV) assertBalancesSumToZero(balances);
	return balances;
}

/** Turns transfers back into balances: the payer's `total` falls, the receiver's rises. */
export function getPublicBalances(reimbursements: readonly Reimbursement[]): Balances {
	const balances: Balances = {};
	const entry = (id: string) => (balances[id] ??= { paid: 0, paidFor: 0, total: 0 });

	for (const { from, to, amount } of reimbursements) {
		const payer = entry(from);
		const receiver = entry(to);
		payer.paidFor += amount;
		payer.total -= amount;
		receiver.paid += amount;
		receiver.total += amount;
	}
	return balances;
}

/**
 * Creditors in ascending id order are paired with debtors in descending id order, each transfer
 * settling the smaller of the two remaining amounts. The pairing depends on ids only, so booking
 * any one suggested transfer leaves the other suggestions unchanged. At most n - 1 transfers.
 */
export function getSuggestedReimbursements(balances: Balances): Reimbursement[] {
	const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);
	const creditors: { id: string; left: number }[] = [];
	const debtors: { id: string; left: number }[] = [];
	for (const id in balances) {
		const { total } = balances[id];
		if (total > 0) creditors.push({ id, left: total });
		else if (total < 0) debtors.push({ id, left: -total });
	}
	creditors.sort(byId);
	debtors.sort(byId);

	const reimbursements: Reimbursement[] = [];
	let c = 0;
	let d = debtors.length - 1;
	while (c < creditors.length && d >= 0) {
		const creditor = creditors[c];
		const debtor = debtors[d];
		const amount = Math.min(creditor.left, debtor.left);
		reimbursements.push({ from: debtor.id, to: creditor.id, amount });
		creditor.left -= amount;
		debtor.left -= amount;
		if (creditor.left === 0) c++;
		if (debtor.left === 0) d--;
	}
	return reimbursements;
}
