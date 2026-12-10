import { describe, expect, it } from 'vitest';
import type { ExpenseFormValues } from '../schemas.js';
import { expensePayload } from './pb-payload.js';

const values: ExpenseFormValues = {
	expenseDate: '2026-04-01',
	title: 'Taxi',
	category: '',
	amount: 2000,
	originalAmount: undefined,
	originalCurrency: '',
	conversionRate: undefined,
	paidBy: 'bob',
	paidFor: [{ participant: 'alice', shares: 100 }],
	splitMode: 'EVENLY',
	saveDefaultSplittingOptions: true,
	isReimbursement: false,
	documents: [],
	notes: undefined,
	recurrenceRule: 'NONE'
};

describe('expensePayload', () => {
	it('sends no recurrence for NONE and { rule } for the others', () => {
		expect(expensePayload(values).recurrence).toBeNull();
		expect(expensePayload({ ...values, recurrenceRule: 'WEEKLY' }).recurrence).toEqual({
			rule: 'WEEKLY'
		});
	});

	it('drops the form-only fields', () => {
		const payload = expensePayload(values);
		expect(payload).not.toHaveProperty('recurrenceRule');
		expect(payload).not.toHaveProperty('saveDefaultSplittingOptions');
	});

	it('adds the client id for a create only', () => {
		expect(expensePayload(values, 'abcdefghijklmno').id).toBe('abcdefghijklmno');
		expect(expensePayload(values)).not.toHaveProperty('id');
	});

	it('keeps everything else as is', () => {
		expect(expensePayload(values)).toMatchObject({
			title: 'Taxi',
			amount: 2000,
			paidBy: 'bob',
			paidFor: [{ participant: 'alice', shares: 100 }],
			splitMode: 'EVENLY'
		});
	});
});
