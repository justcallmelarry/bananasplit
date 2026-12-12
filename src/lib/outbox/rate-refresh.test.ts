import { describe, expect, it } from 'vitest';
import { getCurrency } from '../currency.js';
import type { ExpenseFormValues } from '../schemas.js';
import { withRate } from './rate-refresh.js';

const eur = getCurrency('EUR');

const foreign = (extra: Partial<ExpenseFormValues> = {}): ExpenseFormValues =>
	({
		expenseDate: '2026-04-01',
		title: 'Hotel',
		category: '',
		amount: 10500,
		originalAmount: 10000,
		originalCurrency: 'CHF',
		conversionRate: 1.05,
		paidBy: 'a',
		paidFor: [
			{ participant: 'a', shares: 100 },
			{ participant: 'b', shares: 100 }
		],
		splitMode: 'EVENLY',
		isReimbursement: false,
		notes: '',
		documents: [],
		...extra
	}) as unknown as ExpenseFormValues;

describe('withRate', () => {
	it.each(['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE'] as const)(
		'keeps the typed amount and the shares of a %s split and converts to a new group amount',
		(splitMode) => {
			const values = foreign({ splitMode });
			const result = withRate(values, 1.1, eur, 'x');
			expect(result).toMatchObject({
				kind: 'changed',
				before: 10500,
				after: 11000,
				inGroupCurrency: true,
				scaledShares: false
			});
			if (result.kind !== 'changed') return;
			expect(result.values).toMatchObject({
				amount: 11000,
				originalAmount: 10000,
				conversionRate: 1.1,
				paidFor: values.paidFor
			});
		}
	);

	it('scales BY_AMOUNT shares in proportion so they add up to the new amount', () => {
		const values = foreign({
			splitMode: 'BY_AMOUNT',
			paidFor: [
				{ participant: 'a', shares: 7000 },
				{ participant: 'b', shares: 3500 }
			]
		});
		const result = withRate(values, 1.1, eur, 'x');
		expect(result.kind).toBe('changed');
		if (result.kind !== 'changed') return;
		expect(result.scaledShares).toBe(true);
		const shares = result.values.paidFor.map((p) => p.shares);
		expect(shares).toEqual([7333, 3667]);
		expect(shares.reduce((a, b) => a + b, 0)).toBe(result.values.amount);
	});

	it('keeps the sign of an income', () => {
		const values = foreign({ amount: -10500, originalAmount: -10000 });
		const result = withRate(values, 1.1, eur, 'x');
		expect(result).toMatchObject({ kind: 'changed', after: -11000 });
	});

	it('keeps the group amount of a reimbursement and moves the amount to transfer', () => {
		const values = foreign({ isReimbursement: true, amount: 10500, originalAmount: 10000 });
		const result = withRate(values, 1.05 * 1.05, eur, 'x');
		expect(result).toMatchObject({ kind: 'changed', inGroupCurrency: false, before: 10000 });
		if (result.kind !== 'changed') return;
		expect(result.values.amount).toBe(10500);
		expect(result.values.originalAmount).toBe(result.after);
		expect(result.after).toBeLessThan(10000);
		expect(result.values.conversionRate).toBeCloseTo(1.1025);
	});

	it('reports a rate that leaves the money alone as the same', () => {
		expect(withRate(foreign(), 1.05004, eur, 'x')).toEqual({ kind: 'same' });
	});

	it('leaves an expense in the group currency alone', () => {
		const plain = foreign({ originalAmount: undefined, originalCurrency: '' });
		expect(withRate(plain, 1.1, eur, 'x')).toEqual({ kind: 'skip' });
	});

	it('does not use a rate that is not positive', () => {
		expect(withRate(foreign(), 0, eur, 'x')).toEqual({ kind: 'skip' });
		expect(withRate(foreign(), Number.NaN, eur, 'x')).toEqual({ kind: 'skip' });
	});
});
