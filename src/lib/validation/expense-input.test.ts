import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { getCurrency } from '../currency.js';
import { fieldErrors } from '../form-errors.js';
import { expenseFormSchema } from '../schemas.js';
import { validateExpenseInput } from './expense-input.js';

const TODAY = '2026-12-10';
const schema = expenseFormSchema({ currency: getCurrency('USD'), formatLocale: 'en-US' });

/**
 * The API body in the form schema's input shape: `recurrence: { rule, end }` is `recurrenceRule`
 * and `recurrenceEndDate`.
 */
function zodErrors(body: Record<string, unknown>) {
	const { recurrence, externalId: _id, externalSource: _source, ...rest } = body;
	const given = recurrence as { rule?: unknown; endDate?: unknown } | null | undefined;
	const input =
		recurrence === undefined
			? rest
			: { ...rest, recurrenceRule: given?.rule, recurrenceEndDate: given?.endDate };
	const result = schema.safeParse(input);
	if (result.success) return null;
	const { recurrenceRule, recurrenceEndDate, ...errors } = fieldErrors(result.error);
	return {
		...errors,
		...(recurrenceRule ? { 'recurrence.rule': recurrenceRule } : {}),
		...(recurrenceEndDate ? { 'recurrence.endDate': recurrenceEndDate } : {})
	};
}

const serverErrors = (body: unknown) => validateExpenseInput(body, TODAY).errors;

const valid = {
	expenseDate: '2026-09-01',
	title: 'Dinner',
	amount: 3000,
	paidBy: 'pa',
	paidFor: [
		{ participant: 'pa', shares: 100 },
		{ participant: 'pb', shares: 100 }
	],
	splitMode: 'EVENLY'
};

describe('validateExpenseInput', () => {
	it('fills defaults and normalizes EVENLY shares to 100', () => {
		expect(
			validateExpenseInput(
				{
					title: ' Dinner ',
					amount: -500,
					paidBy: 'pa',
					paidFor: [{ participant: 'pa', shares: 7, amount: 999 }]
				},
				TODAY
			)
		).toEqual({
			value: {
				expenseDate: TODAY,
				title: 'Dinner',
				category: '',
				amount: -500,
				originalAmount: null,
				originalCurrency: '',
				conversionRate: null,
				paidBy: 'pa',
				paidFor: [{ participant: 'pa', shares: 100 }],
				splitMode: 'EVENLY',
				isReimbursement: false,
				notes: '',
				recurrence: null,
				documents: [],
				externalId: '',
				externalSource: ''
			},
			errors: null
		});
	});

	it('accepts null for optional fields', () => {
		const result = validateExpenseInput(
			{
				...valid,
				category: null,
				originalAmount: null,
				originalCurrency: null,
				conversionRate: null,
				notes: null,
				recurrence: null,
				externalId: null,
				externalSource: null
			},
			TODAY
		);
		expect(result.errors).toBeNull();
	});

	it('keeps BY_* shares as sent and deduplicates documents', () => {
		const { value } = validateExpenseInput(
			{
				...valid,
				splitMode: 'BY_AMOUNT',
				paidFor: [
					{ participant: 'pa', shares: 1000 },
					{ participant: 'pb', shares: 2000 }
				],
				documents: ['d1', 'd2', 'd1'],
				recurrence: { rule: 'MONTHLY' },
				externalId: 'row-1',
				externalSource: 'csv'
			},
			TODAY
		);
		expect(value).toMatchObject({
			paidFor: [
				{ participant: 'pa', shares: 1000 },
				{ participant: 'pb', shares: 2000 }
			],
			documents: ['d1', 'd2'],
			recurrence: { rule: 'MONTHLY' },
			externalId: 'row-1',
			externalSource: 'csv'
		});
	});

	it.each([
		[{ amount: '30.00' }, { amount: 'invalid' }],
		[{ paidFor: [{ participant: 'pa', shares: '1' }] }, { 'paidFor.0.shares': 'invalid' }],
		[{ recurrence: 'MONTHLY' }, { recurrence: 'invalid' }],
		[{ recurrence: { rule: 'HOURLY' } }, { 'recurrence.rule': 'invalid' }],
		[{ recurrence: { rule: 'NONE' } }, null],
		[{ expenseDate: 20260901 }, { expenseDate: 'invalid' }],
		[{ externalId: 'x'.repeat(129) }, { externalId: 'max128' }],
		[{ externalSource: 'x'.repeat(65) }, { externalSource: 'max64' }],
		[{ externalId: 5 }, { externalId: 'invalid' }],
		[{ externalId: 'a\nb' }, { externalId: 'invalid' }],
		[{ externalSource: 'bank\u0000' }, { externalSource: 'invalid' }],
		[{ externalId: '   ' }, null]
	])('API-only rules: %j', (overrides, errors) => {
		expect(serverErrors({ ...valid, ...overrides })).toEqual(errors);
	});

	it('trims external keys and keeps their case', () => {
		const { value } = validateExpenseInput(
			{ ...valid, externalId: '  Tx-1 ', externalSource: ' Bank-Import ' },
			TODAY
		);
		expect(value).toMatchObject({ externalId: 'Tx-1', externalSource: 'Bank-Import' });
		const blank = validateExpenseInput({ ...valid, externalId: '   ' }, TODAY).value;
		expect(blank?.externalId).toBe('');
	});

	it('rejects a non-object body', () => {
		for (const body of [null, 'x', 3, []]) expect(serverErrors(body)).toEqual({ '': 'invalid' });
	});
});

describe('parity with expenseFormSchema', () => {
	const rows = (shares: number[], ids = shares.map((_, i) => `p${i}`)) =>
		shares.map((s, i) => ({ participant: ids[i], shares: s }));

	it.each([
		['valid', valid],
		['no title', { ...valid, title: undefined }],
		['short title', { ...valid, title: ' x ' }],
		['emoji title at the limits', { ...valid, title: '🦄'.repeat(200) }],
		['emoji title too short', { ...valid, title: '🦄' }],
		['long title', { ...valid, title: 'x'.repeat(201) }],
		['title type', { ...valid, title: 5 }],
		['no amount', { ...valid, amount: undefined }],
		['zero amount', { ...valid, amount: 0 }],
		['fractional amount', { ...valid, amount: 1.5 }],
		['huge amount', { ...valid, amount: 1_000_000_001 }],
		['max income', { ...valid, amount: -1_000_000_000 }],
		['unsafe amount', { ...valid, amount: 2 ** 60 }],
		['bad date', { ...valid, expenseDate: '1.1.2026' }],
		['a day that does not exist', { ...valid, expenseDate: '2026-02-31' }],
		['category too long', { ...valid, category: 'x'.repeat(16) }],
		['category empty', { ...valid, category: '' }],
		['category type', { ...valid, category: 3 }],
		['zero original amount', { ...valid, originalAmount: 0 }],
		['original amount', { ...valid, originalAmount: 12345, originalCurrency: 'EUR' }],
		['original currency', { ...valid, originalCurrency: 'eur' }],
		['null original currency', { ...valid, originalCurrency: null }],
		['original amount only', { ...valid, originalAmount: 100 }],
		['original currency only', { ...valid, originalCurrency: 'EUR' }],
		['rate only', { ...valid, conversionRate: 1.2 }],
		['currency and rate', { ...valid, originalCurrency: 'EUR', conversionRate: 1.2 }],
		[
			'complete original',
			{ ...valid, originalAmount: 100, originalCurrency: 'EUR', conversionRate: 1.2 }
		],
		['zero rate', { ...valid, conversionRate: 0 }],
		['negative rate', { ...valid, conversionRate: -1 }],
		['rate type', { ...valid, conversionRate: true }],
		['no payer', { ...valid, paidBy: undefined }],
		['empty payer', { ...valid, paidBy: '' }],
		['long payer', { ...valid, paidBy: 'x'.repeat(16) }],
		['payer type', { ...valid, paidBy: 4 }],
		['no rows', { ...valid, paidFor: [] }],
		['101 rows', { ...valid, paidFor: rows(Array(101).fill(100)) }],
		['paidFor type', { ...valid, paidFor: 'x' }],
		['null row', { ...valid, paidFor: [null, { participant: 'pb', shares: 100 }] }],
		['row participant type', { ...valid, paidFor: [{ participant: 1, shares: 100 }] }],
		['row participant empty', { ...valid, paidFor: [{ participant: '', shares: 100 }] }],
		['row shares type', { ...valid, paidFor: [{ participant: 'pa', shares: true }] }],
		['zero share', { ...valid, paidFor: rows([0, 100]) }],
		['negative share', { ...valid, paidFor: rows([-5, 100]) }],
		['fractional share', { ...valid, splitMode: 'BY_SHARES', paidFor: rows([1.5, 100]) }],
		['duplicate participant', { ...valid, paidFor: rows([100, 100], ['pa', 'pa']) }],
		['by amount', { ...valid, splitMode: 'BY_AMOUNT', paidFor: rows([1000, 2000]) }],
		['by amount off by one', { ...valid, splitMode: 'BY_AMOUNT', paidFor: rows([1000, 1999]) }],
		[
			'income by amount',
			{ ...valid, amount: -3000, splitMode: 'BY_AMOUNT', paidFor: rows([1000, 2000]) }
		],
		['by amount with a zero share', { ...valid, splitMode: 'BY_AMOUNT', paidFor: rows([0, 3000]) }],
		['shares at the cap', { ...valid, splitMode: 'BY_SHARES', paidFor: rows([4.5e6, 4.5e6]) }],
		[
			'shares over the cap',
			{ ...valid, splitMode: 'BY_SHARES', paidFor: rows([4.5e6, 4.5e6 + 1]) }
		],
		['percentages', { ...valid, splitMode: 'BY_PERCENTAGE', paidFor: rows([3334, 3333, 3333]) }],
		['percentages short', { ...valid, splitMode: 'BY_PERCENTAGE', paidFor: rows([5000, 4999]) }],
		[
			'percentages short with a type error',
			{ ...valid, splitMode: 'BY_PERCENTAGE', title: 5, paidFor: rows([5000, 4999]) }
		],
		[
			'percentages short with a bad amount',
			{ ...valid, splitMode: 'BY_PERCENTAGE', amount: 0, paidFor: rows([5000, 4999]) }
		],
		['split mode', { ...valid, splitMode: 'HALVES' }],
		['reimbursement', { ...valid, isReimbursement: true }],
		['reimbursement type', { ...valid, isReimbursement: 'yes' }],
		['documents', { ...valid, documents: ['d1', 'd2'] }],
		['document empty', { ...valid, documents: [''] }],
		['document type', { ...valid, documents: [5] }],
		['101 documents', { ...valid, documents: Array.from({ length: 101 }, (_, i) => `d${i}`) }],
		['long notes', { ...valid, notes: 'x'.repeat(5001) }],
		['emoji notes at the limit', { ...valid, notes: '🦄'.repeat(5000) }],
		['notes type', { ...valid, notes: 1 }],
		['recurrence', { ...valid, recurrence: { rule: 'WEEKLY' } }],
		['bad recurrence', { ...valid, recurrence: { rule: 'HOURLY' } }],
		['end date', { ...valid, recurrence: { rule: 'WEEKLY', endDate: '2026-09-08' } }],
		[
			'end date before the next',
			{ ...valid, recurrence: { rule: 'WEEKLY', endDate: '2026-09-07' } }
		],
		['end date that is not one', { ...valid, recurrence: { rule: 'WEEKLY', endDate: 'soon' } }],
		['end date of another type', { ...valid, recurrence: { rule: 'DAILY', endDate: 5 } }],
		['no end date', { ...valid, recurrence: { rule: 'DAILY', endDate: null } }],
		['empty end date', { ...valid, recurrence: { rule: 'DAILY', endDate: '' } }],
		['end date without a rule', { ...valid, recurrence: { rule: 'NONE', endDate: '2020-01-01' } }],
		['bad end date without a rule', { ...valid, recurrence: { rule: 'NONE', endDate: 5 } }],
		['bad end date and bad rule', { ...valid, recurrence: { rule: 'HOURLY', endDate: 5 } }],
		[
			'end date before the next with a type error',
			{ ...valid, title: 5, recurrence: { rule: 'WEEKLY', endDate: '2026-09-02' } }
		],
		[
			'end date with a malformed start date (bananasplit#194)',
			{ ...valid, expenseDate: '2026-9-1', recurrence: { rule: 'MONTHLY', endDate: '2026-09-02' } }
		],
		[
			'malformed end date with a malformed start date',
			{ ...valid, expenseDate: '2026-9-1', recurrence: { rule: 'MONTHLY', endDate: 'soon' } }
		],
		['empty object but the date', { expenseDate: '2026-09-01' }]
	])('%s', (_, body) => {
		expect(serverErrors(body)).toEqual(zodErrors(body as Record<string, unknown>));
	});

	it('agrees on generated input', () => {
		const ids = fc.constantFrom('pa', 'pb', 'pc', 'pd', '', 'x'.repeat(16));
		const text = fc.oneof(
			fc.string({ maxLength: 8 }),
			fc.constantFrom('', ' ', 'x', 'xy', '🦄', '🦄🦄', 'x'.repeat(200), 'x'.repeat(201))
		);
		const anything = fc.oneof(
			fc.constant(undefined),
			fc.constant(null),
			fc.boolean(),
			fc.integer(),
			text
		);
		// Numeric fields: the form also takes typed text there, the API only numbers.
		const junk = fc.constantFrom(undefined, null, true, false);
		const amount = fc.oneof(
			fc.integer({ min: -5000, max: 5000 }),
			fc.constantFrom(0, 1.5, 1_000_000_000, -1_000_000_000, 1_000_000_001, 2 ** 53)
		);
		const share = fc.oneof(
			{ weight: 6, arbitrary: fc.integer({ min: -10, max: 5000 }) },
			{ weight: 1, arbitrary: fc.constantFrom(0, 1.5, 3334, 3333, 4_500_000, 10_000) },
			{ weight: 1, arbitrary: junk }
		);
		const row = fc.oneof(
			{ weight: 8, arbitrary: fc.record({ participant: ids, shares: share }) },
			{ weight: 1, arbitrary: anything }
		);
		const body = fc.record(
			{
				expenseDate: fc.constantFrom('2026-09-01', '2026-9-1', 5),
				title: fc.oneof({ weight: 4, arbitrary: text }, { weight: 1, arbitrary: anything }),
				category: fc.oneof(ids, fc.constantFrom(5, true)),
				amount: fc.oneof({ weight: 6, arbitrary: amount }, { weight: 1, arbitrary: junk }),
				originalAmount: fc.oneof(amount, fc.constant(true)),
				originalCurrency: fc.constantFrom('', 'EUR', 'eur', null, 5),
				conversionRate: fc.constantFrom(0, -1, 0.5, 2, true),
				paidBy: fc.oneof(ids, anything),
				paidFor: fc.oneof(
					{ weight: 8, arbitrary: fc.array(row, { maxLength: 5 }) },
					{
						weight: 1,
						arbitrary: fc.array(fc.record({ participant: ids, shares: share }), {
							minLength: 100,
							maxLength: 101
						})
					},
					{ weight: 1, arbitrary: anything }
				),
				splitMode: fc.constantFrom('EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT', 'X', 1),
				isReimbursement: fc.constantFrom(true, false, 'x'),
				documents: fc.oneof(fc.array(fc.oneof(ids, fc.constant(5)), { maxLength: 3 }), anything),
				notes: fc.oneof(text, fc.constant(5)),
				recurrence: fc.record(
					{
						rule: fc.constantFrom('NONE', 'DAILY', 'MONTHLY', 'HOURLY', 5),
						endDate: fc.constantFrom(
							null,
							'',
							'2026-09-01',
							'2026-09-02',
							'2026-10-01',
							'2027-02-30',
							'soon',
							5,
							{}
						)
					},
					{ requiredKeys: ['rule'] }
				)
			},
			{ requiredKeys: [] }
		);
		fc.assert(
			fc.property(body, (b) => {
				// A missing date is `today` for the API but an error in the form.
				const withDate = { expenseDate: '2026-09-01', ...b };
				expect(serverErrors(withDate)).toEqual(zodErrors(withDate));
			}),
			{ numRuns: 3000 }
		);
	});
});
