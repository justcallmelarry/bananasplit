import { describe, expect, it } from 'vitest';
import { getCurrency } from './currency.js';
import { expenseFormSchema, groupFormSchema, type ExpenseFormInput } from './schemas.js';

const USD = getCurrency('USD');
const schema = expenseFormSchema({ currency: USD, formatLocale: 'en-US' });

function issueMessages(input: unknown, s = schema): string[] {
	const result = s.safeParse(input);
	return result.success ? [] : result.error.issues.map((i) => i.message);
}

function expense(overrides: Partial<ExpenseFormInput> = {}): ExpenseFormInput {
	return {
		expenseDate: '2026-09-01',
		title: 'Dinner',
		amount: '30.00',
		paidBy: 'a',
		splitMode: 'EVENLY',
		saveDefaultSplittingOptions: false,
		isReimbursement: false,
		paidFor: [
			{ participant: 'a', shares: '1' },
			{ participant: 'b', shares: '1' }
		],
		...overrides
	};
}

// Ported from Spliit's schemas.test.ts with identical cases.
function byAmountExpense(amount: string, shares: string[]) {
	return {
		expenseDate: new Date('2026-09-01'),
		title: 'Dinner',
		amount,
		paidBy: 'a',
		splitMode: 'BY_AMOUNT',
		saveDefaultSplittingOptions: false,
		isReimbursement: false,
		paidFor: shares.map((shares, i) => ({ participant: `p${i}`, shares }))
	};
}

describe('expenseFormSchema, split by amount', () => {
	it('accepts amounts that add up to the expense amount', () => {
		expect(
			issueMessages(byAmountExpense('524.34', ['110.11', '209.74', '104.87', '89.14', '10.48']))
		).toEqual([]);
	});

	it('rejects amounts one cent off', () => {
		expect(
			issueMessages(byAmountExpense('524.34', ['110.11', '209.74', '104.87', '89.14', '10.49']))
		).toEqual(['amountSum']);
	});

	it('sums amounts typed with a decimal comma', () => {
		expect(issueMessages(byAmountExpense('100', ['50', '30', '20,00']))).toEqual([]);
	});

	it('takes the amounts of an income as magnitudes', () => {
		expect(issueMessages(byAmountExpense('-100', ['60', '40']))).toEqual([]);
		expect(issueMessages(byAmountExpense('-100', ['60', '50']))).toEqual(['amountSum']);
	});

	it('reports an emptied amount instead of throwing on it', () => {
		expect(issueMessages(byAmountExpense('100', ['60', '']))).toEqual([
			'noZeroShares',
			'amountSum'
		]);
	});
});

describe('expenseFormSchema, output', () => {
	it('parses the amount into minor units and normalizes shares', () => {
		const out = schema.parse(expense({ amount: '1,234.56' }));
		expect(out).toMatchObject({
			expenseDate: '2026-09-01',
			amount: 123456,
			category: '',
			documents: [],
			recurrenceRule: 'NONE',
			originalCurrency: '',
			paidFor: [
				{ participant: 'a', shares: 100 },
				{ participant: 'b', shares: 100 }
			]
		});
	});

	it('scales shares by 100 and percentages to a 10000 total', () => {
		const byShares = schema.parse(
			expense({
				splitMode: 'BY_SHARES',
				paidFor: [
					{ participant: 'a', shares: '1.5' },
					{ participant: 'b', shares: '2,5' }
				]
			})
		);
		expect(byShares.paidFor.map((p) => p.shares)).toEqual([150, 250]);

		const byPercent = schema.parse(
			expense({
				splitMode: 'BY_PERCENTAGE',
				paidFor: [
					{ participant: 'a', shares: '33.33' },
					{ participant: 'b', shares: '33.33' },
					{ participant: 'c', shares: '33.34%' }
				]
			})
		);
		expect(byPercent.paidFor.map((p) => p.shares)).toEqual([3333, 3333, 3334]);
	});

	it('keeps numbers as already-normalized minor units and weights', () => {
		const out = schema.parse(
			expense({
				amount: 1000,
				splitMode: 'BY_AMOUNT',
				paidFor: [
					{ participant: 'a', shares: 600 },
					{ participant: 'b', shares: 400 }
				]
			})
		);
		expect(out.amount).toBe(1000);
		expect(out.paidFor.map((p) => p.shares)).toEqual([600, 400]);
	});

	it('parses with the format locale', () => {
		const eur = getCurrency('EUR');
		const de = expenseFormSchema({ currency: eur, formatLocale: 'de-DE' });
		expect(de.parse(expense({ amount: '1.234,56' })).amount).toBe(123456);
		expect(de.parse(expense({ amount: '12,30 €' })).amount).toBe(1230);
	});

	it('parses the original amount in the original currency', () => {
		const out = schema.parse(
			expense({ originalAmount: '1500', originalCurrency: 'JPY', conversionRate: '0,0064' })
		);
		expect(out).toMatchObject({
			originalAmount: 1500,
			originalCurrency: 'JPY',
			conversionRate: 0.0064
		});
		expect(
			issueMessages(
				expense({ originalAmount: '1500.5', originalCurrency: 'JPY', conversionRate: '0.0064' })
			)
		).toEqual(['tooManyDecimals']);
		expect(schema.parse(expense({ originalAmount: '', conversionRate: '' }))).toMatchObject({
			originalAmount: undefined,
			conversionRate: undefined
		});
	});

	it('converts a Date to a local YYYY-MM-DD', () => {
		expect(schema.parse(expense({ expenseDate: new Date(2026, 0, 31) })).expenseDate).toBe(
			'2026-01-31'
		);
	});

	it('allows negative amounts (income) and reimbursements', () => {
		expect(schema.parse(expense({ amount: '-30', isReimbursement: true })).amount).toBe(-3000);
	});
});

const OTHER = { originalAmount: '1500', originalCurrency: 'JPY', conversionRate: '0.0064' };

describe('expenseFormSchema, errors', () => {
	it.each([
		[{ title: undefined }, 'titleRequired'],
		[{ title: 'x' }, 'min2'],
		[{ title: 'x'.repeat(201) }, 'max200'],
		[{ amount: undefined }, 'amountRequired'],
		[{ amount: '' }, 'amountRequired'],
		[{ amount: '0' }, 'amountNotZero'],
		[{ amount: 'abc' }, 'invalidNumber'],
		[{ amount: '1.005' }, 'tooManyDecimals'],
		[{ amount: '10000000.01' }, 'amountTenMillion'],
		[{ amount: '-10000000.01' }, 'amountTenMillion'],
		[{ amount: 1.5 }, 'invalidNumber'],
		[{ ...OTHER, originalAmount: '0' }, 'amountNotZero'],
		[{ ...OTHER, conversionRate: '0' }, 'ratePositive'],
		[{ ...OTHER, conversionRate: 'x' }, 'invalidNumber'],
		[{ paidBy: undefined }, 'paidByRequired'],
		[{ paidBy: '' }, 'paidByRequired'],
		[{ paidFor: [] }, 'paidForMin1'],
		[{ paidFor: [{ participant: 'a', shares: '0' }] }, 'noZeroShares'],
		[{ paidFor: [{ participant: 'a', shares: 'many' }] }, 'invalidNumber'],
		[{ notes: 'x'.repeat(5001) }, 'max5000'],
		[{ expenseDate: '1.1.2026' }, 'invalidDate'],
		[{ ...OTHER, originalCurrency: 'eur' }, 'currencyCode'],
		[{ ...OTHER, originalCurrency: 'USD' }, 'sameCurrency']
	] as [Partial<ExpenseFormInput>, string][])('%j -> %s', (overrides, message) => {
		expect(issueMessages(expense(overrides))).toEqual([message]);
	});

	it.each([
		[{ originalAmount: '1500' }, ['originalCurrencyRequired', 'conversionRateRequired']],
		[{ originalCurrency: 'JPY' }, ['originalAmountRequired', 'conversionRateRequired']],
		[{ conversionRate: '0.0064' }, ['originalAmountRequired', 'originalCurrencyRequired']]
	] as [Partial<ExpenseFormInput>, string[]][])(
		'all three of the original amount, currency and rate or none: %j',
		(overrides, messages) => {
			expect(issueMessages(expense(overrides)).sort()).toEqual(messages.sort());
		}
	);

	it('limits the total number of shares to what the split engine accepts', () => {
		const bySharesExpense = (shares: string[]) =>
			expense({
				splitMode: 'BY_SHARES',
				paidFor: shares.map((s, i) => ({ participant: `p${i}`, shares: s }))
			});
		expect(issueMessages(bySharesExpense(['45000', '45000']))).toEqual([]);
		expect(issueMessages(bySharesExpense(['45000', '45000.01']))).toEqual(['sharesTooLarge']);
	});

	it('requires percentages to add up to 100', () => {
		expect(
			issueMessages(
				expense({
					splitMode: 'BY_PERCENTAGE',
					paidFor: [
						{ participant: 'a', shares: '50' },
						{ participant: 'b', shares: '49.99' }
					]
				})
			)
		).toEqual(['percentageSum']);
	});
});

describe('groupFormSchema', () => {
	const group = {
		name: 'Trip',
		currency: '€',
		currencyCode: 'EUR',
		participants: [{ name: 'Alice' }, { id: 'abcdefghijklmno', name: 'Bob' }]
	};

	it('accepts a valid group and trims names', () => {
		const out = groupFormSchema.parse({ ...group, name: '  Trip  ' });
		expect(out.name).toBe('Trip');
	});

	it.each([
		[{ name: 'T' }, 'min2'],
		[{ name: 'x'.repeat(51) }, 'max50'],
		[{ information: 'x'.repeat(10001) }, 'max10000'],
		[{ currency: '' }, 'min1'],
		[{ currency: 'toolong' }, 'max5'],
		[{ currencyCode: 'eu' }, 'currencyCode'],
		[{ participants: [] }, 'min1'],
		[{ participants: [{ name: 'A' }] }, 'min2'],
		// PocketBase counts characters, so one emoji is too short and 50 are not too long.
		[{ participants: [{ name: '🦄' }] }, 'min2'],
		[{ name: '🦄'.repeat(51) }, 'max50']
	])('%j -> %s', (overrides, message) => {
		const result = groupFormSchema.safeParse({ ...group, ...overrides });
		expect(result.success ? [] : result.error.issues.map((i) => i.message)).toEqual([message]);
	});

	it('counts characters, not UTF-16 units', () => {
		expect(groupFormSchema.safeParse({ ...group, name: '🦄'.repeat(50) }).success).toBe(true);
		expect(groupFormSchema.safeParse({ ...group, currency: '💰💰💰💰💰' }).success).toBe(true);
	});

	it('accepts an empty or missing currency code (custom currency)', () => {
		expect(groupFormSchema.safeParse({ ...group, currency: 'kr', currencyCode: '' }).success).toBe(
			true
		);
		expect(groupFormSchema.safeParse({ ...group, currencyCode: null }).success).toBe(true);
	});

	it('rejects duplicate participant names case-insensitively', () => {
		const result = groupFormSchema.safeParse({
			...group,
			participants: [{ name: 'Alice' }, { name: 'alice ' }]
		});
		expect(result.success).toBe(false);
		expect(result.error?.issues).toEqual([
			expect.objectContaining({
				message: 'duplicateParticipantName',
				path: ['participants', 1, 'name']
			})
		]);
	});
});
