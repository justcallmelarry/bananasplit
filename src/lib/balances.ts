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

/**
 * Sums stored amounts per participant; shares are never recomputed. In dev builds a ledger that
 * is not integer-valued or whose owed amounts do not add up to the expense throws, which also
 * guarantees that the balances sum to 0.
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
		balance.total = balance.paid - balance.paidFor;
	}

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

/**
 * Who owes whom without simplifying (bananasplit#170): everyone an expense was for owes its payer
 * their stored share, and each pair's debts are netted, so nobody is told to pay someone they
 * never shared an expense with. A reimbursement is an expense like any other and pays its pair
 * down. Each person's transfers add up to their balance. Largest first, then by ids.
 */
export function getPairwiseReimbursements(expenses: readonly LedgerExpense[]): Reimbursement[] {
	// Keyed by the lower id, then the higher one; positive means the lower id owes the higher one.
	const net = new Map<string, Map<string, number>>();
	for (const expense of expenses) {
		const payer = expense.paidBy;
		for (const { participantId, amount } of expense.owed) {
			if (participantId === payer || amount === 0) continue;
			const [low, high, owed] =
				participantId < payer ? [participantId, payer, amount] : [payer, participantId, -amount];
			const row = net.get(low) ?? net.set(low, new Map()).get(low)!;
			row.set(high, (row.get(high) ?? 0) + owed);
		}
	}

	const reimbursements: Reimbursement[] = [];
	for (const [low, row] of net) {
		for (const [high, owed] of row) {
			if (owed > 0) reimbursements.push({ from: low, to: high, amount: owed });
			else if (owed < 0) reimbursements.push({ from: high, to: low, amount: -owed });
		}
	}
	const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
	return reimbursements.sort(
		(a, b) => b.amount - a.amount || byId(a.from, b.from) || byId(a.to, b.to)
	);
}
