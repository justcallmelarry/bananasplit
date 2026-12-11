import { describe, expect, it } from 'vitest';
import { apiExample } from './api-example.js';

const base = {
	baseUrl: 'https://split.example.com/',
	groupId: 'g1',
	currency: '€',
	currencyCode: 'EUR',
	participantNames: ['Anna', 'Bob', 'Cleo']
};

describe('apiExample', () => {
	it('signs in and creates an expense in the group', () => {
		const text = apiExample(base);
		expect(text).toContain("'https://split.example.com/api/collections/users/auth-with-password'");
		expect(text).toContain("'https://split.example.com/api/bananasplit/groups/g1/expenses'");
		expect(text).toContain('YOUR_EMAIL');
		expect(text).toContain('YOUR_PASSWORD');
		expect(text).toContain('"amountDecimal":"12.50"');
		expect(text).toContain('"paidBy":"Anna"');
		expect(text).toContain('"participants":["Anna","Bob"]');
	});

	it('uses the digits of the currency', () => {
		expect(apiExample({ ...base, currencyCode: 'JPY', currency: '¥' })).toContain(
			'"amountDecimal":"12"'
		);
		expect(apiExample({ ...base, currencyCode: 'KWD', currency: 'KD' })).toContain(
			'"amountDecimal":"12.500"'
		);
	});

	it('quotes names with apostrophes for the shell', () => {
		const text = apiExample({ ...base, participantNames: ["Zoë O'Neil"] });
		expect(text).toContain(`Zoë O'\\''Neil`);
	});

	it('falls back to a placeholder without participants', () => {
		expect(apiExample({ ...base, participantNames: [] })).toContain('"paidBy":"NAME"');
	});
});
