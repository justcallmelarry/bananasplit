/// <reference types="node" />
import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import {
	getBalances,
	getPairwiseReimbursements,
	getPublicBalances,
	getSuggestedReimbursements,
	type Balances,
	type LedgerExpense,
	type Reimbursement
} from './balances.js';
import { expenseToLedger, expensesToLedger } from './pb-mappers.js';
import { computeOwed, MAX_AMOUNT } from './splits/index.js';
import { SPLIT_MODES, type SplitMode } from './types.js';

function expense(
	id: string,
	paidBy: string,
	amount: number,
	paidFor: { id: string; shares: number }[],
	splitMode: SplitMode = 'EVENLY'
): LedgerExpense {
	const owed = computeOwed({
		seed: id,
		amount,
		splitMode,
		paidFor: paidFor.map(({ id, shares }) => ({ participant: id, shares }))
	});
	return {
		id,
		amount,
		paidBy,
		owed: [...owed].map(([participantId, owed]) => ({ participantId, amount: owed }))
	};
}

function evenly(id: string, paidBy: string, amount: number, paidFor: string[]): LedgerExpense {
	return expense(
		id,
		paidBy,
		amount,
		paidFor.map((id) => ({ id, shares: 100 }))
	);
}

function transfer(id: string, { from, to, amount }: Reimbursement): LedgerExpense {
	return { id, amount, paidBy: from, owed: [{ participantId: to, amount }] };
}

const sumOfTotals = (balances: Balances) =>
	Object.values(balances).reduce((sum, { total }) => sum + total, 0);

const nonZero = (balances: Balances) =>
	Object.fromEntries(Object.entries(balances).filter(([, b]) => b.paid !== 0 || b.paidFor !== 0));

describe('getBalances', () => {
	it('is empty for an empty ledger', () => {
		expect(getBalances([])).toEqual({});
		expect(getSuggestedReimbursements({})).toEqual([]);
	});

	it('splits an expense evenly between the participants', () => {
		const balances = getBalances([evenly('e1', 'alice', 3000, ['alice', 'bob'])]);

		expect(balances.alice).toEqual({ paid: 3000, paidFor: 1500, total: 1500 });
		expect(balances.bob).toEqual({ paid: 0, paidFor: 1500, total: -1500 });
	});

	it('counts a reimbursement like any other expense', () => {
		const balances = getBalances([
			evenly('e1', 'alice', 3000, ['alice', 'bob']),
			evenly('e2', 'bob', 1500, ['alice'])
		]);

		expect(balances.alice.total).toBe(0);
		expect(balances.bob.total).toBe(0);
	});

	it('sums the stored owed amounts and never recomputes shares', () => {
		const balances = getBalances([
			{
				id: 'e1',
				amount: 100,
				paidBy: 'alice',
				owed: [
					{ participantId: 'alice', amount: 1 },
					{ participantId: 'bob', amount: 99 }
				]
			}
		]);

		expect(balances.alice).toEqual({ paid: 100, paidFor: 1, total: 99 });
		expect(balances.bob).toEqual({ paid: 0, paidFor: 99, total: -99 });
	});

	it('lists a participant who only paid or only owes', () => {
		const balances = getBalances([evenly('e1', 'alice', 100, ['bob'])]);
		expect(Object.keys(balances).sort()).toEqual(['alice', 'bob']);
	});

	it('never produces a negative zero', () => {
		const balances = getBalances([
			evenly('e1', 'alice', 100, ['alice']),
			evenly('e2', 'bob', 5, ['bob'])
		]);
		for (const { paid, paidFor, total } of Object.values(balances)) {
			for (const value of [paid, paidFor, total]) expect(Object.is(value, -0)).toBe(false);
		}
	});

	it('handles an income (negative amount)', () => {
		const balances = getBalances([evenly('e1', 'alice', -100, ['alice', 'bob', 'carol'])]);
		expect(sumOfTotals(balances)).toBe(0);
		expect(balances.alice.paid).toBe(-100);
		expect(balances.alice.paidFor + balances.bob.paidFor + balances.carol.paidFor).toBe(-100);
	});

	describe('dev assertions', () => {
		it('rejects owed amounts that do not add up to the expense', () => {
			const broken: LedgerExpense = {
				id: 'e1',
				amount: 100,
				paidBy: 'alice',
				owed: [{ participantId: 'bob', amount: 99 }]
			};
			expect(() => getBalances([broken])).toThrow(/owed amounts sum to 99, not 100/);
		});

		it('rejects fractional amounts', () => {
			expect(() =>
				getBalances([
					{ id: 'e1', amount: 10.5, paidBy: 'a', owed: [{ participantId: 'b', amount: 10.5 }] }
				])
			).toThrow(/not an integer/);
			expect(() =>
				getBalances([
					{ id: 'e1', amount: 10, paidBy: 'a', owed: [{ participantId: 'b', amount: 10.5 }] }
				])
			).toThrow(/not an integer/);
		});
	});
});

describe('getSuggestedReimbursements', () => {
	it('pairs the lowest-id creditor with the highest-id debtor', () => {
		const balances: Balances = {
			c1: { paid: 0, paidFor: 0, total: 5 },
			c2: { paid: 0, paidFor: 0, total: 3 },
			d1: { paid: 0, paidFor: 0, total: -2 },
			d2: { paid: 0, paidFor: 0, total: -6 }
		};

		expect(getSuggestedReimbursements(balances)).toEqual([
			{ from: 'd2', to: 'c1', amount: 5 },
			{ from: 'd2', to: 'c2', amount: 1 },
			{ from: 'd1', to: 'c2', amount: 2 }
		]);
	});

	it('suggests nothing when everyone is square', () => {
		expect(
			getSuggestedReimbursements({
				a: { paid: 5, paidFor: 5, total: 0 },
				b: { paid: 0, paidFor: 0, total: 0 }
			})
		).toEqual([]);
	});

	it('uses one transfer for two people', () => {
		const balances = getBalances([evenly('e1', 'alice', 7777, ['alice', 'bob'])]);
		const [only, ...rest] = getSuggestedReimbursements(balances);
		expect(rest).toEqual([]);
		expect(only).toMatchObject({ from: 'bob', to: 'alice' });
		expect([3888, 3889]).toContain(only.amount);
		expect(only.amount).toBe(balances.bob.paidFor);
	});

	it('brings every balance to zero once the suggestions are booked', () => {
		const expenses = [
			evenly('e1', 'alice', 500000, ['alice', 'bob', 'carol']),
			evenly('e2', 'bob', 12345, ['alice', 'bob', 'carol']),
			evenly('e3', 'carol', 999, ['alice', 'bob'])
		];
		const reimbursements = getSuggestedReimbursements(getBalances(expenses));
		expect(reimbursements.length).toBeGreaterThan(0);

		const settled = [...expenses, ...reimbursements.map((r, i) => transfer(`s${i}`, r))];
		for (const { total } of Object.values(getBalances(settled))) expect(total).toBe(0);
		expect(getSuggestedReimbursements(getBalances(settled))).toEqual([]);
	});

	it('offers the whole credit back', () => {
		const balances = getBalances([evenly('e1', 'alice', 100, ['alice', 'bob', 'carol'])]);
		const offeredToAlice = getSuggestedReimbursements(balances)
			.filter(({ to }) => to === 'alice')
			.reduce((sum, { amount }) => sum + amount, 0);
		expect(offeredToAlice).toBe(balances.alice.total);
	});
});

describe('getPairwiseReimbursements', () => {
	it('follows the expenses instead of simplifying', () => {
		// Ada paid 30.00 for all three, Bo paid 12.00 for Bo and Cy: Ada +20, Bo -4, Cy -16.
		const expenses = [
			evenly('e1', 'ada', 3000, ['ada', 'bo', 'cy']),
			evenly('e2', 'bo', 1200, ['bo', 'cy'])
		];
		expect(getPairwiseReimbursements(expenses)).toEqual([
			{ from: 'bo', to: 'ada', amount: 1000 },
			{ from: 'cy', to: 'ada', amount: 1000 },
			{ from: 'cy', to: 'bo', amount: 600 }
		]);
		expect(getSuggestedReimbursements(getBalances(expenses))).toHaveLength(2);
	});

	it("nets a pair's debts in both directions", () => {
		const expenses = [
			evenly('e1', 'ada', 1000, ['ada', 'bo']),
			evenly('e2', 'bo', 600, ['ada', 'bo'])
		];
		expect(getPairwiseReimbursements(expenses)).toEqual([{ from: 'bo', to: 'ada', amount: 200 }]);
		expect(
			getPairwiseReimbursements([evenly('e1', 'ada', 800, ['ada', 'bo']), ...expenses.slice(1)])
		).toEqual([{ from: 'bo', to: 'ada', amount: 100 }]);
	});

	it('leaves out pairs that are square and what people owe themselves', () => {
		const expenses = [
			evenly('e1', 'ada', 1000, ['ada', 'bo']),
			evenly('e2', 'bo', 1000, ['ada', 'bo']),
			evenly('e3', 'cy', 500, ['cy'])
		];
		expect(getPairwiseReimbursements(expenses)).toEqual([]);
	});

	it('pays a pair down with a reimbursement and turns an income around', () => {
		const lunch = evenly('e1', 'ada', 1000, ['ada', 'bo']);
		expect(
			getPairwiseReimbursements([lunch, transfer('r1', { from: 'bo', to: 'ada', amount: 300 })])
		).toEqual([{ from: 'bo', to: 'ada', amount: 200 }]);
		const refund: LedgerExpense = {
			id: 'i1',
			amount: -400,
			paidBy: 'ada',
			owed: [
				{ participantId: 'ada', amount: -200 },
				{ participantId: 'bo', amount: -200 }
			]
		};
		expect(getPairwiseReimbursements([refund])).toEqual([{ from: 'ada', to: 'bo', amount: 200 }]);
	});

	it('shows a payment booked between people who shared nothing as a debt of its own', () => {
		// Cy settled the simplified way by paying Ada, though Cy's debt was to Bo.
		const expenses = [
			evenly('e1', 'ada', 1000, ['ada', 'bo']),
			evenly('e2', 'bo', 1000, ['bo', 'cy']),
			transfer('r1', { from: 'cy', to: 'ada', amount: 500 })
		];
		expect(getSuggestedReimbursements(getBalances(expenses))).toEqual([]);
		expect(getPairwiseReimbursements(expenses)).toEqual([
			{ from: 'ada', to: 'cy', amount: 500 },
			{ from: 'bo', to: 'ada', amount: 500 },
			{ from: 'cy', to: 'bo', amount: 500 }
		]);
	});
});

describe('getPublicBalances', () => {
	it('turns transfers into balances', () => {
		const balances = getPublicBalances([
			{ from: 'bob', to: 'alice', amount: 30 },
			{ from: 'carol', to: 'alice', amount: 20 }
		]);

		expect(balances).toEqual({
			bob: { paid: 0, paidFor: 30, total: -30 },
			alice: { paid: 50, paidFor: 0, total: 50 },
			carol: { paid: 0, paidFor: 20, total: -20 }
		});
	});
});

describe('split modes', () => {
	const trio = (mode: SplitMode, amount: number, shares: number[]) =>
		getBalances([
			expense(
				'e1',
				'alice',
				amount,
				['alice', 'bob', 'carol']
					.slice(0, shares.length)
					.map((id, i) => ({ id, shares: shares[i] })),
				mode
			)
		]);

	it('leaves exact BY_AMOUNT shares untouched', () => {
		const balances = trio('BY_AMOUNT', 1000, [333, 333, 334]);
		expect([balances.alice.paidFor, balances.bob.paidFor, balances.carol.paidFor]).toEqual([
			333, 333, 334
		]);
		expect(sumOfTotals(balances)).toBe(0);
	});

	it('rounds BY_PERCENTAGE shares without losing a minor unit', () => {
		const balances = trio('BY_PERCENTAGE', 100, [3333, 3333, 3334]);
		expect(sumOfTotals(balances)).toBe(0);
		expect(balances.alice.paidFor + balances.bob.paidFor + balances.carol.paidFor).toBe(100);
	});

	it('splits BY_SHARES proportionally to the last minor unit', () => {
		const balances = trio('BY_SHARES', 100, [100, 200]);
		expect([balances.alice.paidFor, balances.bob.paidFor]).toEqual([33, 67]);
		expect(sumOfTotals(balances)).toBe(0);
	});

	it('does not lose a minor unit when 100 is split three ways or 1000 seven ways', () => {
		expect(sumOfTotals(getBalances([evenly('e1', 'alice', 100, ['alice', 'bob', 'carol'])]))).toBe(
			0
		);
		const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
		const balances = getBalances([evenly('e1', 'a', 1000, seven)]);
		expect(sumOfTotals(balances)).toBe(0);
		expect(seven.reduce((sum, id) => sum + balances[id].paidFor, 0)).toBe(1000);
	});
});

const RUNS = Number(process.env.BALANCES_RUNS ?? 150);

const ID_UNIT = fc.constantFrom(...'0123456789abcdefghijklmnopqrstuvwxyz');
const participantIds = (n: number) =>
	fc.uniqueArray(fc.string({ unit: ID_UNIT, minLength: 15, maxLength: 15 }), {
		minLength: n,
		maxLength: n
	});

const magnitude = fc.oneof(
	{ weight: 6, arbitrary: fc.integer({ min: 1, max: 100_000 }) },
	{ weight: 3, arbitrary: fc.integer({ min: 1, max: MAX_AMOUNT }) },
	{ weight: 1, arbitrary: fc.constantFrom(1, MAX_AMOUNT) }
);

type Spec =
	| {
			kind: 'split';
			paidBy: number;
			members: number[];
			mode: SplitMode;
			magnitude: number;
			income: boolean;
			weights: number[];
	  }
	| { kind: 'reimbursement'; from: number; offset: number; magnitude: number };

const spec = (n: number): fc.Arbitrary<Spec> =>
	fc.oneof(
		{
			weight: 8,
			arbitrary: fc.record({
				kind: fc.constant('split' as const),
				paidBy: fc.nat({ max: n - 1 }),
				members: fc.subarray(
					Array.from({ length: n }, (_, i) => i),
					{ minLength: 1 }
				),
				mode: fc.constantFrom(...SPLIT_MODES),
				magnitude,
				income: fc.integer({ min: 0, max: 6 }).map((v) => v === 0),
				weights: fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: n, maxLength: n })
			})
		},
		{
			weight: 2,
			arbitrary: fc.record({
				kind: fc.constant('reimbursement' as const),
				from: fc.nat({ max: n - 1 }),
				offset: fc.integer({ min: 1, max: n - 1 }),
				magnitude
			})
		}
	);

function apportioned(total: number, weights: number[]): number[] {
	const owed = computeOwed({
		seed: 'weights',
		amount: total,
		splitMode: 'BY_SHARES',
		paidFor: weights.map((shares, i) => ({ participant: String(i).padStart(3, '0'), shares }))
	});
	return [...owed.values()];
}

function build(ids: string[], s: Spec, index: number): LedgerExpense {
	const id = `e${index}`;
	if (s.kind === 'reimbursement') {
		return transfer(id, {
			from: ids[s.from],
			to: ids[(s.from + s.offset) % ids.length],
			amount: s.magnitude
		});
	}
	const amount = s.income ? -s.magnitude : s.magnitude;
	const weights = s.members.map((m) => s.weights[m]);
	const stated: Record<SplitMode, number[]> = {
		EVENLY: weights.map(() => 100),
		BY_SHARES: weights.map((w) => w * 100),
		BY_PERCENTAGE: apportioned(10_000, weights),
		BY_AMOUNT: apportioned(s.magnitude, weights)
	};
	return expense(
		id,
		ids[s.paidBy],
		amount,
		s.members.map((m, i) => ({ id: ids[m], shares: stated[s.mode][i] })),
		s.mode
	);
}

type Ledger = { ids: string[]; expenses: LedgerExpense[] };

const ledger: fc.Arbitrary<Ledger> = fc
	.integer({ min: 2, max: 20 })
	.chain((n) =>
		fc.record({
			ids: participantIds(n),
			specs: fc.array(spec(n), { minLength: 1, maxLength: 500 })
		})
	)
	.map(({ ids, specs }) => ({ ids, expenses: specs.map((s, i) => build(ids, s, i)) }));

const ledgerWithShuffles = ledger.chain((l) =>
	fc.record({
		ledger: fc.constant(l),
		order: fc.shuffledSubarray(l.expenses, {
			minLength: l.expenses.length,
			maxLength: l.expenses.length
		}),
		rowOrders: fc.array(fc.integer({ min: 0, max: 1_000_000 }), {
			minLength: l.expenses.length,
			maxLength: l.expenses.length
		})
	})
);

function rotateRows(expenses: LedgerExpense[], offsets: number[]): LedgerExpense[] {
	return expenses.map((e, i) => {
		const shift = e.owed.length === 0 ? 0 : offsets[i] % e.owed.length;
		return { ...e, owed: [...e.owed.slice(shift), ...e.owed.slice(0, shift)].reverse() };
	});
}

function assertProperty<T>(property: fc.IPropertyWithHooks<[T]>) {
	fc.assert(property, { numRuns: RUNS });
}

describe('properties over random ledgers (2..20 participants, 1..500 expenses)', () => {
	it('balances sum to exactly zero and paid sums to the expense amounts', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const balances = getBalances(expenses);
				const values = Object.values(balances);
				expect(values.reduce((sum, b) => sum + b.total, 0)).toBe(0);
				expect(values.reduce((sum, b) => sum + b.paid, 0)).toBe(
					expenses.reduce((sum, e) => sum + e.amount, 0)
				);
				expect(values.reduce((sum, b) => sum + b.paidFor, 0)).toBe(
					expenses.reduce((sum, e) => sum + e.amount, 0)
				);
				for (const { paid, paidFor, total } of values) {
					for (const v of [paid, paidFor, total]) {
						expect(Number.isSafeInteger(v)).toBe(true);
						expect(Object.is(v, -0)).toBe(false);
					}
					expect(total).toBe(paid - paidFor);
				}
			})
		);
	});

	it('suggests valid transfers: positive integers, debtor to creditor, no self-transfers, at most n - 1', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const balances = getBalances(expenses);
				const transfers = getSuggestedReimbursements(balances);
				const involved = Object.values(balances).filter((b) => b.total !== 0).length;

				expect(transfers.length).toBeLessThanOrEqual(Math.max(0, involved - 1));
				expect(transfers.length).toBeLessThanOrEqual(Object.keys(balances).length - 1);
				for (const { from, to, amount } of transfers) {
					expect(Number.isSafeInteger(amount) && amount > 0).toBe(true);
					expect(from).not.toBe(to);
					expect(balances[from].total).toBeLessThan(0);
					expect(balances[to].total).toBeGreaterThan(0);
				}
				expect(involved === 0).toBe(transfers.length === 0);
			})
		);
	});

	it('booking every suggested transfer brings all balances to zero', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const transfers = getSuggestedReimbursements(getBalances(expenses));
				const settled = getBalances([
					...expenses,
					...transfers.map((t, i) => transfer(`s${i}`, t))
				]);
				for (const { total } of Object.values(settled)) expect(total).toBe(0);
			})
		);
	});

	it('the suggestions reproduce the balances through getPublicBalances', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const balances = getBalances(expenses);
				const settled = getPublicBalances(getSuggestedReimbursements(balances));
				for (const id in balances) {
					expect(settled[id]?.total ?? 0).toBe(balances[id].total);
				}
				for (const id in settled) expect(balances[id].total).toBe(settled[id].total);
			})
		);
	});

	it('pairwise transfers add up to each balance and booking them settles everyone', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const balances = getBalances(expenses);
				const transfers = getPairwiseReimbursements(expenses);
				const pairs = new Set<string>();
				for (const { from, to, amount } of transfers) {
					expect(Number.isSafeInteger(amount) && amount > 0).toBe(true);
					expect(from).not.toBe(to);
					const pair = [from, to].sort().join(' ');
					expect(pairs.has(pair)).toBe(false);
					pairs.add(pair);
				}
				const settled = getPublicBalances(transfers);
				for (const id in balances) expect(settled[id]?.total ?? 0).toBe(balances[id].total);
				const booked = [...expenses, ...transfers.map((t, i) => transfer(`s${i}`, t))];
				for (const { total } of Object.values(getBalances(booked))) expect(total).toBe(0);
				expect(getPairwiseReimbursements(booked)).toEqual([]);
			})
		);
	});

	it('is independent of expense order and owed-row order', () => {
		assertProperty(
			fc.property(ledgerWithShuffles, ({ ledger: { expenses }, order, rowOrders }) => {
				const expected = getBalances(expenses);
				const shuffled = rotateRows(order, rowOrders);
				const actual = getBalances(shuffled);

				expect(actual).toEqual(expected);
				expect(getSuggestedReimbursements(actual)).toEqual(getSuggestedReimbursements(expected));
				expect(getPairwiseReimbursements(shuffled)).toEqual(getPairwiseReimbursements(expenses));
			})
		);
	});

	it('follows the participant, not its id, when ids are relabelled', () => {
		assertProperty(
			fc.property(ledger, ({ ids, expenses }) => {
				const reversed = [...ids].reverse();
				const swap = new Map(ids.map((id, i) => [id, reversed[i]]));
				const relabelled = expenses.map((e) => ({
					...e,
					paidBy: swap.get(e.paidBy)!,
					owed: e.owed.map((o) => ({ ...o, participantId: swap.get(o.participantId)! }))
				}));
				const original = getBalances(expenses);
				const mirrored = getBalances(relabelled);
				for (const id in original) expect(mirrored[swap.get(id)!]).toEqual(original[id]);
			})
		);
	});

	it('adding then removing an expense restores the balances exactly', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const [added, ...base] = expenses;
				const before = getBalances(base);

				expect(getBalances([...base, added].filter((e) => e !== added))).toEqual(before);

				const offset: LedgerExpense = {
					...added,
					id: 'offset',
					amount: -added.amount,
					owed: added.owed.map((o) => ({ ...o, amount: -o.amount }))
				};
				expect(nonZero(getBalances([...base, added, offset]))).toEqual(nonZero(before));
			})
		);
	});

	it('booking any one suggested transfer leaves the other suggestions unchanged', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const transfers = getSuggestedReimbursements(getBalances(expenses));
				transfers.forEach((booked, index) => {
					const after = getSuggestedReimbursements(
						getBalances([...expenses, transfer('booked', booked)])
					);
					expect(after).toEqual(transfers.filter((_, i) => i !== index));
				});
			})
		);
	});
});

describe('differential against a naive BigInt reference', () => {
	function referenceTotals(expenses: LedgerExpense[]) {
		const paid = new Map<string, bigint>();
		const paidFor = new Map<string, bigint>();
		const bump = (map: Map<string, bigint>, id: string, by: number) =>
			map.set(id, (map.get(id) ?? 0n) + BigInt(by));
		for (const e of expenses) {
			bump(paid, e.paidBy, e.amount);
			for (const o of e.owed) bump(paidFor, o.participantId, o.amount);
		}
		const ids = new Set([...paid.keys(), ...paidFor.keys()]);
		return new Map(
			[...ids].map((id) => {
				const p = paid.get(id) ?? 0n;
				const f = paidFor.get(id) ?? 0n;
				return [id, { paid: p, paidFor: f, total: p - f }] as const;
			})
		);
	}

	function referenceSuggestions(totals: Map<string, bigint>) {
		const left = new Map([...totals].filter(([, t]) => t !== 0n));
		const out: Reimbursement[] = [];
		for (;;) {
			const creditors = [...left]
				.filter(([, t]) => t > 0n)
				.map(([id]) => id)
				.sort();
			const debtors = [...left]
				.filter(([, t]) => t < 0n)
				.map(([id]) => id)
				.sort();
			if (creditors.length === 0 || debtors.length === 0) return out;
			const to = creditors[0];
			const from = debtors[debtors.length - 1];
			const credit = left.get(to)!;
			const debt = -left.get(from)!;
			const give = credit < debt ? credit : debt;
			out.push({ from, to, amount: Number(give) });
			for (const [id, delta] of [
				[to, -give],
				[from, give]
			] as const) {
				const next = left.get(id)! + delta;
				if (next === 0n) left.delete(id);
				else left.set(id, next);
			}
		}
	}

	it('gives the same balances and suggestions', () => {
		assertProperty(
			fc.property(ledger, ({ expenses }) => {
				const reference = referenceTotals(expenses);
				const balances = getBalances(expenses);

				expect(new Set(Object.keys(balances))).toEqual(new Set(reference.keys()));
				for (const [id, expected] of reference) {
					expect(balances[id]).toEqual({
						paid: Number(expected.paid),
						paidFor: Number(expected.paidFor),
						total: Number(expected.total)
					});
				}

				const totals = new Map([...reference].map(([id, b]) => [id, b.total]));
				expect(getSuggestedReimbursements(balances)).toEqual(referenceSuggestions(totals));
			})
		);
	});
});

describe('pb-mappers', () => {
	const record = {
		id: 'e1',
		amount: 300,
		paid_by: 'alice',
		expand: {
			expense_paid_for_via_expense: [
				{ participant: 'alice', amount: 100, shares: 100 },
				{ participant: 'bob', amount: 200, shares: 200 }
			]
		}
	};

	it('maps an expanded expense record into a ledger expense', () => {
		expect(expenseToLedger(record)).toEqual({
			id: 'e1',
			amount: 300,
			paidBy: 'alice',
			owed: [
				{ participantId: 'alice', amount: 100 },
				{ participantId: 'bob', amount: 200 }
			]
		});
		expect(getBalances(expensesToLedger([record])).bob.total).toBe(-200);
	});

	it('refuses a record fetched without the expand', () => {
		expect(() => expenseToLedger({ id: 'e1', amount: 300, paid_by: 'alice' })).toThrow(
			/without expense_paid_for_via_expense/
		);
	});
});

describe('integer-only guard', () => {
	it.each(['balances.ts', 'pb-mappers.ts'])('%s has no division or rounding', (file) => {
		const code = readFileSync(new URL(file, import.meta.url), 'utf8')
			.replace(/^import .*$/gm, '')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/\/\/.*$/gm, '');
		expect(code).not.toContain('/');
		expect(code).not.toMatch(/Math\.(round|floor|ceil|trunc)|toFixed|parseFloat/);
	});
});

describe('ledger checks in dev builds', () => {
	it('refuses an expense whose owed amounts do not add up to the amount', () => {
		const broken: LedgerExpense = {
			id: 'e1',
			amount: 100,
			paidBy: 'alice',
			owed: [
				{ participantId: 'alice', amount: 50 },
				{ participantId: 'bob', amount: 49 }
			]
		};
		expect(() => getBalances([broken])).toThrow('Expense e1: owed amounts sum to 99, not 100');
	});

	it('leaves the ledger unchecked in production builds', () => {
		vi.stubEnv('DEV', false);
		try {
			const broken: LedgerExpense = {
				id: 'e1',
				amount: 100,
				paidBy: 'alice',
				owed: [{ participantId: 'bob', amount: 99 }]
			};
			expect(getBalances([broken]).bob.paidFor).toBe(99);
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it('refuses a fractional amount', () => {
		const fractional: LedgerExpense = {
			id: 'e2',
			amount: 10.5,
			paidBy: 'alice',
			owed: [{ participantId: 'alice', amount: 10 }]
		};
		expect(() => getBalances([fractional])).toThrow('Expense e2: amount is not an integer');
	});

	it('refuses a fractional owed amount', () => {
		const fractional: LedgerExpense = {
			id: 'e3',
			amount: 10,
			paidBy: 'alice',
			owed: [{ participantId: 'bob', amount: 10.5 }]
		};
		expect(() => getBalances([fractional])).toThrow(
			'Expense e3: owed amount of bob is not an integer'
		);
	});
});

describe('getSuggestedReimbursements on balances that do not add up to zero', () => {
	const balance = (total: number): Balances[string] => ({ paid: 0, paidFor: 0, total });

	it('stops when only creditors are left', () => {
		expect(getSuggestedReimbursements({ alice: balance(100) })).toEqual([]);
	});

	it('stops when only debtors are left', () => {
		expect(getSuggestedReimbursements({ alice: balance(-100) })).toEqual([]);
	});

	it('stops once the debts are settled while credit remains', () => {
		expect(getSuggestedReimbursements({ alice: balance(300), bob: balance(-100) })).toEqual([
			{ from: 'bob', to: 'alice', amount: 100 }
		]);
	});

	it('stops once the credit is used up while debt remains', () => {
		expect(getSuggestedReimbursements({ alice: balance(100), bob: balance(-300) })).toEqual([
			{ from: 'bob', to: 'alice', amount: 100 }
		]);
	});
});
