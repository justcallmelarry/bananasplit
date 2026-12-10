import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { getBalances } from './balances.js';
import { computeOwed } from './splits/index.js';
import {
	filterExpensesByDateRange,
	getExpensesByCategory,
	getExpensesByMonth,
	getRecurringSpending,
	getSpendingByCategory,
	getSpendingByParticipant,
	getSpendingOverTime,
	getSpendingSummary,
	getTotalActiveUserPaidFor,
	getTotalActiveUserShare,
	getTotalGroupSpending,
	recurringCost,
	UNCATEGORIZED,
	type RecurringStatsSeries,
	type StatsExpense
} from './totals.js';

function makeExpense(partial: Partial<StatsExpense>): StatsExpense {
	return {
		id: 'expense',
		title: 'Expense',
		amount: 0,
		category: null,
		isReimbursement: false,
		expenseDate: '2024-01-01',
		paidBy: 'alice',
		owed: [],
		...partial
	};
}

function owedExpense(
	id: string,
	paidBy: string,
	amount: number,
	owed: [string, number][],
	partial: Partial<StatsExpense> = {}
): StatsExpense {
	return makeExpense({
		id,
		paidBy,
		amount,
		owed: owed.map(([participantId, owedAmount]) => ({ participantId, amount: owedAmount })),
		...partial
	});
}

const groceries = {
	key: 'food-and-drink.groceries',
	grouping: 'Food and Drink',
	name: 'Groceries'
};
const transport = { key: 'transportation.car', grouping: 'Transportation', name: 'Car' };

describe('stored owed amounts', () => {
	it('reads a share verbatim instead of recomputing the split', () => {
		const uneven = owedExpense('e1', 'alice', 9500, [
			['alice', 5000],
			['bob', 4500]
		]);

		expect(getTotalActiveUserShare('alice', [uneven])).toBe(5000);
		expect(getTotalActiveUserShare('bob', [uneven])).toBe(4500);
		expect(getSpendingByParticipant([{ id: 'alice', name: 'Alice' }], [uneven])[0].share).toBe(
			5000
		);
	});

	it('hands out the leftover unit of 95.00 over three as 31.67, 31.67 and 31.66', () => {
		const expense = owedExpense('e1', 'alice', 9500, [
			['alice', 3167],
			['bob', 3167],
			['carol', 3166]
		]);

		const shares = ['alice', 'bob', 'carol'].map((id) => getTotalActiveUserShare(id, [expense]));

		expect(shares).toEqual([3167, 3167, 3166]);
		expect(shares.reduce((sum, share) => sum + share, 0)).toBe(9500);
	});
});

describe('getTotalGroupSpending', () => {
	it('sums expenses and incomes and ignores reimbursements', () => {
		expect(
			getTotalGroupSpending([
				makeExpense({ amount: 1000 }),
				makeExpense({ amount: -300 }),
				makeExpense({ amount: 5000, isReimbursement: true })
			])
		).toBe(700);
	});
});

describe('getTotalActiveUserPaidFor', () => {
	it('sums what the participant paid, without reimbursements', () => {
		const expenses = [
			makeExpense({ amount: 1000, paidBy: 'alice' }),
			makeExpense({ amount: 400, paidBy: 'bob' }),
			makeExpense({ amount: 900, paidBy: 'alice', isReimbursement: true })
		];

		expect(getTotalActiveUserPaidFor('alice', expenses)).toBe(1000);
		expect(getTotalActiveUserPaidFor('bob', expenses)).toBe(400);
	});

	it('is zero without an active participant', () => {
		expect(getTotalActiveUserPaidFor(null, [makeExpense({ amount: 1000 })])).toBe(0);
	});
});

describe('getTotalActiveUserShare', () => {
	const participants = ['alice', 'bob', 'carol'];
	const expenses = [
		owedExpense('e1', 'alice', 9500, [
			['alice', 3167],
			['bob', 3167],
			['carol', 3166]
		]),
		owedExpense('e2', 'bob', 10000, [
			['alice', 3333],
			['bob', 6667]
		])
	];

	it('sums to the group total once every participant is counted', () => {
		const total = participants.reduce((sum, id) => sum + getTotalActiveUserShare(id, expenses), 0);

		expect(total).toBe(getTotalGroupSpending(expenses));
	});

	it('is zero for someone who is not part of any expense, or for nobody', () => {
		expect(getTotalActiveUserShare('dave', expenses)).toBe(0);
		expect(getTotalActiveUserShare(null, expenses)).toBe(0);
	});

	it('ignores reimbursements, which balances deliberately count', () => {
		const settlement = owedExpense('s1', 'alice', 500, [['bob', 500]], { isReimbursement: true });

		expect(getTotalActiveUserShare('bob', [settlement])).toBe(0);
		expect(getBalances([settlement]).bob.paidFor).toBe(500);
	});

	it('counts an income as a negative share', () => {
		const income = owedExpense('i1', 'alice', -1000, [
			['alice', -500],
			['bob', -500]
		]);

		expect(getTotalActiveUserShare('bob', [income])).toBe(-500);
	});
});

describe('getSpendingByCategory', () => {
	it('aggregates by category, ignores reimbursements and sorts by total', () => {
		const result = getSpendingByCategory([
			makeExpense({ amount: 1000, category: groceries }),
			makeExpense({ amount: 500, category: groceries }),
			makeExpense({ amount: 3000, category: transport }),
			makeExpense({ amount: 9999, category: transport, isReimbursement: true })
		]);

		expect(result).toEqual([
			{ key: 'transportation.car', grouping: 'Transportation', name: 'Car', total: 3000 },
			{
				key: 'food-and-drink.groceries',
				grouping: 'Food and Drink',
				name: 'Groceries',
				total: 1500
			}
		]);
	});

	it('treats a missing category as Uncategorized/General', () => {
		expect(getSpendingByCategory([makeExpense({ amount: 200, category: null })])).toEqual([
			{ ...UNCATEGORIZED, total: 200 }
		]);
	});

	it('drops categories whose net total is zero', () => {
		expect(
			getSpendingByCategory([
				makeExpense({ amount: 1000, category: groceries }),
				makeExpense({ amount: -1000, category: groceries })
			])
		).toEqual([]);
	});
});

describe('getExpensesByCategory', () => {
	it('returns only the matching category, excludes reimbursements and sorts newest first', () => {
		const older = makeExpense({ id: 'a', category: groceries, expenseDate: '2024-01-10' });
		const newer = makeExpense({ id: 'b', category: groceries, expenseDate: '2024-02-20' });
		const otherCategory = makeExpense({ id: 'c', category: transport, expenseDate: '2024-03-01' });
		const reimbursement = makeExpense({
			id: 'd',
			category: groceries,
			isReimbursement: true,
			expenseDate: '2024-04-01'
		});

		const result = getExpensesByCategory(
			[older, newer, otherCategory, reimbursement],
			groceries.key
		);

		expect(result.map((expense) => expense.id)).toEqual(['b', 'a']);
	});

	it('matches expenses without a category against the uncategorized key', () => {
		const uncategorized = makeExpense({ id: 'a', category: null });
		const categorized = makeExpense({ id: 'b', category: groceries });

		const result = getExpensesByCategory([uncategorized, categorized], UNCATEGORIZED.key);

		expect(result.map((expense) => expense.id)).toEqual(['a']);
	});

	it('lists exactly the expenses that make up the category total', () => {
		const expenses = [
			makeExpense({ id: 'a', amount: 1000, category: groceries }),
			makeExpense({ id: 'b', amount: 500, category: null }),
			makeExpense({ id: 'c', amount: 300, category: groceries, isReimbursement: true })
		];

		for (const { key, total } of getSpendingByCategory(expenses)) {
			expect(getTotalGroupSpending(getExpensesByCategory(expenses, key))).toBe(total);
		}
	});
});

describe('getExpensesByMonth', () => {
	it('returns only the matching month, excludes reimbursements and sorts newest first', () => {
		const early = makeExpense({ id: 'a', expenseDate: '2024-03-05' });
		const late = makeExpense({ id: 'b', expenseDate: '2024-03-25' });
		const otherMonth = makeExpense({ id: 'c', expenseDate: '2024-04-01' });
		const reimbursement = makeExpense({
			id: 'd',
			isReimbursement: true,
			expenseDate: '2024-03-15'
		});

		const result = getExpensesByMonth([early, late, otherMonth, reimbursement], '2024-03');

		expect(result.map((expense) => expense.id)).toEqual(['b', 'a']);
	});
});

describe('getSpendingByParticipant', () => {
	const alice = { id: 'alice', name: 'Alice' };
	const bob = { id: 'bob', name: 'Bob' };

	it('computes paid and share per participant, sorted by amount paid', () => {
		const expenses = [
			owedExpense('e1', 'alice', 1000, [
				['alice', 500],
				['bob', 500]
			])
		];

		expect(getSpendingByParticipant([bob, alice], expenses)).toEqual([
			{ participantId: 'alice', name: 'Alice', paid: 1000, paidCount: 1, share: 500 },
			{ participantId: 'bob', name: 'Bob', paid: 0, paidCount: 0, share: 500 }
		]);
	});

	it('skips reimbursements and people who are not listed', () => {
		const expenses = [
			owedExpense('e1', 'carol', 600, [
				['alice', 300],
				['carol', 300]
			]),
			owedExpense('s1', 'bob', 200, [['alice', 200]], { isReimbursement: true })
		];

		expect(getSpendingByParticipant([alice, bob], expenses)).toEqual([
			{ participantId: 'alice', name: 'Alice', paid: 0, paidCount: 0, share: 300 },
			{ participantId: 'bob', name: 'Bob', paid: 0, paidCount: 0, share: 0 }
		]);
	});

	it('adds up to the total the group spent', () => {
		const participants = [alice, bob, { id: 'carol', name: 'Carol' }];
		const expenses = [
			owedExpense('e1', 'alice', 9500, [
				['alice', 3167],
				['bob', 3167],
				['carol', 3166]
			]),
			owedExpense('e2', 'bob', 3300, [
				['alice', 1100],
				['bob', 1100],
				['carol', 1100]
			])
		];

		const result = getSpendingByParticipant(participants, expenses);

		expect(result.reduce((sum, { share }) => sum + share, 0)).toBe(getTotalGroupSpending(expenses));
		expect(result.reduce((sum, { paid }) => sum + paid, 0)).toBe(getTotalGroupSpending(expenses));
	});
});

describe('filterExpensesByDateRange', () => {
	const expenses = [
		{ expenseDate: '2026-01-15' },
		{ expenseDate: '2026-02-10' },
		{ expenseDate: '2026-03-20' }
	];

	it('returns everything when no bounds are given', () => {
		expect(filterExpensesByDateRange(expenses)).toHaveLength(3);
	});

	it('filters inclusively on both bounds', () => {
		expect(filterExpensesByDateRange(expenses, '2026-02-10', '2026-03-20')).toEqual([
			expenses[1],
			expenses[2]
		]);
		expect(filterExpensesByDateRange(expenses, '2026-02-01', '2026-02-28')).toEqual([expenses[1]]);
	});

	it('supports an open-ended lower or upper bound', () => {
		expect(filterExpensesByDateRange(expenses, '2026-02-10')).toHaveLength(2);
		expect(filterExpensesByDateRange(expenses, undefined, '2026-02-10')).toHaveLength(2);
	});
});

describe('getSpendingOverTime', () => {
	it('buckets by month and fills the gaps between first and last', () => {
		const result = getSpendingOverTime([
			makeExpense({ amount: 1000, expenseDate: '2026-01-15' }),
			makeExpense({ amount: 500, expenseDate: '2026-01-20' }),
			makeExpense({ amount: 9999, expenseDate: '2026-01-05', isReimbursement: true }),
			makeExpense({ amount: 300, expenseDate: '2026-03-01' })
		]);

		expect(result).toEqual([
			{ month: '2026-01', total: 1500 },
			{ month: '2026-02', total: 0 },
			{ month: '2026-03', total: 300 }
		]);
	});

	it('crosses a year boundary', () => {
		const result = getSpendingOverTime([
			makeExpense({ amount: 100, expenseDate: '2025-11-30' }),
			makeExpense({ amount: 200, expenseDate: '2026-02-01' })
		]);

		expect(result.map(({ month }) => month)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
	});

	it('returns an empty array when there are no expenses', () => {
		expect(getSpendingOverTime([])).toEqual([]);
	});

	it('matches the expenses listed for each month', () => {
		const expenses = [
			makeExpense({ amount: 1000, expenseDate: '2026-01-15' }),
			makeExpense({ amount: 300, expenseDate: '2026-03-01' })
		];

		for (const { month, total } of getSpendingOverTime(expenses)) {
			expect(getTotalGroupSpending(getExpensesByMonth(expenses, month))).toBe(total);
		}
	});
});

describe('getSpendingSummary', () => {
	it('computes count, average, largest expense and active span', () => {
		const result = getSpendingSummary([
			makeExpense({ amount: 1000, title: 'Hotel', expenseDate: '2026-01-15' }),
			makeExpense({ amount: 500, title: 'Lunch', expenseDate: '2026-01-10' }),
			makeExpense({
				amount: 99999,
				title: 'Refund',
				expenseDate: '2026-01-20',
				isReimbursement: true
			})
		]);

		expect(result).toEqual({
			expenseCount: 2,
			totalSpending: 1500,
			averageExpense: 750,
			largestExpense: { title: 'Hotel', amount: 1000 },
			firstDate: '2026-01-10',
			lastDate: '2026-01-15'
		});
	});

	it('rounds the average half away from zero', () => {
		const average = (...amounts: number[]) =>
			getSpendingSummary(amounts.map((amount) => makeExpense({ amount }))).averageExpense;

		expect(average(1, 2)).toBe(2);
		expect(average(1, 1, 2)).toBe(1);
		expect(average(-1, -2)).toBe(-2);
	});

	it('returns a zeroed summary with no expenses', () => {
		expect(getSpendingSummary([])).toEqual({
			expenseCount: 0,
			totalSpending: 0,
			averageExpense: 0,
			largestExpense: null,
			firstDate: null,
			lastDate: null
		});
	});
});

describe('getRecurringSpending', () => {
	const series = (
		rule: RecurringStatsSeries['rule'],
		amount: number,
		partial: Partial<RecurringStatsSeries> = {}
	): RecurringStatsSeries => ({
		rule,
		amount,
		status: 'active',
		isReimbursement: false,
		...partial
	});

	it('summarizes active series per period', () => {
		const result = getRecurringSpending([
			series('MONTHLY', 1000),
			series('MONTHLY', 500),
			series('WEEKLY', 700),
			series('DAILY', 100),
			series('YEARLY', 12000),
			series('MONTHLY', 999, { isReimbursement: true })
		]);

		expect(result.count).toBe(5);
		expect(result.byPeriod).toEqual([
			{ period: 'DAILY', count: 1, total: 100 },
			{ period: 'WEEKLY', count: 1, total: 700 },
			{ period: 'MONTHLY', count: 2, total: 1500 },
			{ period: 'YEARLY', count: 1, total: 12000 }
		]);
		// 100 * 365.25/12 + 700 * 365.25/84 + 1500 + 12000/12 = 8587.5
		expect(result.estimatedMonthly).toBe(8588);
		// yearly is computed on its own, not as monthly x 12
		// 100 * 365.25 + 700 * 365.25/7 + 1500 * 12 + 12000 = 103,050
		expect(result.estimatedYearly).toBe(103050);
	});

	it('counts only active series', () => {
		const result = getRecurringSpending([
			series('MONTHLY', 1000),
			series('MONTHLY', 2000, { status: 'paused' }),
			series('WEEKLY', 3000, { status: 'ended' })
		]);

		expect(result.count).toBe(1);
		expect(result.byPeriod).toEqual([{ period: 'MONTHLY', count: 1, total: 1000 }]);
		expect(result.estimatedMonthly).toBe(1000);
		expect(result.estimatedYearly).toBe(12000);
	});

	it('returns an empty summary when there are no active series', () => {
		expect(getRecurringSpending([series('MONTHLY', 1000, { status: 'ended' })])).toEqual({
			count: 0,
			byPeriod: [],
			estimatedMonthly: 0,
			estimatedYearly: 0
		});
		expect(getRecurringSpending([]).estimatedMonthly).toBe(0);
	});
});

describe('recurringCost', () => {
	it('normalises one amount to an average month or year', () => {
		expect(recurringCost(1000, 'MONTHLY', 'perMonth')).toBe(1000);
		expect(recurringCost(1000, 'MONTHLY', 'perYear')).toBe(12000);
		expect(recurringCost(12000, 'YEARLY', 'perMonth')).toBe(1000);
		expect(recurringCost(12000, 'YEARLY', 'perYear')).toBe(12000);
		expect(recurringCost(700, 'WEEKLY', 'perMonth')).toBe(3044);
		expect(recurringCost(700, 'WEEKLY', 'perYear')).toBe(36525);
		expect(recurringCost(100, 'DAILY', 'perMonth')).toBe(3044);
		expect(recurringCost(100, 'DAILY', 'perYear')).toBe(36525);
	});
});

describe('totals per participant (random ledgers)', () => {
	const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i).padStart(2, '0')}`);

	const ledger = fc.integer({ min: 2, max: 20 }).chain((n) =>
		fc
			.array(
				fc.record({
					paidBy: fc.nat({ max: n - 1 }),
					amount: fc.integer({ min: 1, max: 5_000_000 }),
					income: fc.boolean(),
					isReimbursement: fc.integer({ min: 0, max: 4 }).map((v) => v === 0),
					mode: fc.constantFrom('EVENLY', 'BY_SHARES'),
					members: fc.subarray(
						Array.from({ length: n }, (_, i) => i),
						{ minLength: 1 }
					),
					weights: fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: n, maxLength: n }),
					month: fc.integer({ min: 1, max: 12 })
				}),
				{ minLength: 1, maxLength: 25 }
			)
			.map((specs) => {
				const participants = ids(n);
				const expenses = specs.map((spec, index) => {
					const id = `e${index}`;
					const amount = spec.income ? -spec.amount : spec.amount;
					const owed = computeOwed({
						seed: id,
						amount,
						splitMode: spec.mode as 'EVENLY' | 'BY_SHARES',
						paidFor: spec.members.map((member) => ({
							participant: participants[member],
							shares: spec.mode === 'EVENLY' ? 100 : spec.weights[member] * 100
						}))
					});
					return makeExpense({
						id,
						amount,
						paidBy: participants[spec.paidBy],
						isReimbursement: spec.isReimbursement,
						expenseDate: `2026-${String(spec.month).padStart(2, '0')}-15`,
						owed: [...owed].map(([participantId, owedAmount]) => ({
							participantId,
							amount: owedAmount
						}))
					});
				});
				return { participants, expenses };
			})
	);

	it('sum to the group total, and agree with the single-participant totals', () => {
		fc.assert(
			fc.property(ledger, ({ participants, expenses }) => {
				const total = getTotalGroupSpending(expenses);
				const byParticipant = getSpendingByParticipant(
					participants.map((id) => ({ id, name: id })),
					expenses
				);

				expect(byParticipant.reduce((sum, { share }) => sum + share, 0)).toBe(total);
				expect(byParticipant.reduce((sum, { paid }) => sum + paid, 0)).toBe(total);
				for (const { participantId, paid, share } of byParticipant) {
					expect(getTotalActiveUserShare(participantId, expenses)).toBe(share);
					expect(getTotalActiveUserPaidFor(participantId, expenses)).toBe(paid);
				}
				expect(getSpendingByCategory(expenses).reduce((sum, { total }) => sum + total, 0)).toBe(
					total
				);
				expect(getSpendingOverTime(expenses).reduce((sum, { total }) => sum + total, 0)).toBe(
					total
				);
			}),
			{ numRuns: 300 }
		);
	});

	it('equal what the balances charge when there are no reimbursements', () => {
		fc.assert(
			fc.property(ledger, ({ participants, expenses }) => {
				const spending = expenses.filter((expense) => !expense.isReimbursement);
				const balances = getBalances(spending);

				for (const id of participants) {
					expect(getTotalActiveUserShare(id, spending)).toBe(balances[id]?.paidFor ?? 0);
					expect(getTotalActiveUserPaidFor(id, spending)).toBe(balances[id]?.paid ?? 0);
				}
			}),
			{ numRuns: 300 }
		);
	});
});
