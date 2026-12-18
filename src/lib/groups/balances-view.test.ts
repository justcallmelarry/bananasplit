import { describe, expect, it } from 'vitest';
import { getBalances, getSuggestedReimbursements, type LedgerExpense } from '../balances.js';
import { getCurrency } from '../currency.js';
import { expenseFormSchema } from '../schemas.js';
import { computeOwed } from '../splits/index.js';
import { newRecordId } from '../records.js';
import { draftInput, reimbursementDraft } from './expense-draft.js';
import {
	balanceRows,
	balancesText,
	reimbursementFromQuery,
	reimbursementQuery
} from './balances-view.js';

const people = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase() }));

describe('balanceRows', () => {
	it('keeps the participant order and includes people without a balance', () => {
		const rows = balanceRows({ b: { paid: 0, paidFor: 0, total: 0 } }, people);
		expect(rows.map((r) => [r.participantId, r.total, r.barPercent])).toEqual([
			['a', 0, 0],
			['b', 0, 0],
			['c', 0, 0],
			['d', 0, 0]
		]);
	});

	it('sizes bars against the largest balance, whichever way it points', () => {
		const rows = balanceRows(
			{
				a: { paid: 0, paidFor: 0, total: 1000 },
				b: { paid: 0, paidFor: 0, total: -4000 },
				c: { paid: 0, paidFor: 0, total: 3000 }
			},
			people
		);
		expect(rows.map((r) => r.barPercent)).toEqual([25, 100, 75, 0]);
		expect(rows[1].total).toBe(-4000);
	});
});

describe('reimbursement query', () => {
	const ids = people.map((p) => p.id);

	it('round-trips a suggestion', () => {
		const suggestion = { from: 'a', to: 'c', amount: 1234 };
		expect(
			reimbursementFromQuery(new URLSearchParams(reimbursementQuery(suggestion)), ids)
		).toEqual(suggestion);
	});

	it('rejects anything that is not a payment between two members', () => {
		const query = (q: string) => reimbursementFromQuery(new URLSearchParams(q), ids);
		expect(query('')).toBeNull();
		expect(query('reimbursement=no&from=a&to=b&amount=100')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=a&amount=100')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=zzz&amount=100')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=b')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=b&amount=0')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=b&amount=-5')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=b&amount=1.5')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=b&amount=1e3')).toBeNull();
		expect(query('reimbursement=yes&from=a&to=b&amount=99999999999999999999')).toBeNull();
	});
});

describe('reimbursementDraft', () => {
	const context = { currency: getCurrency('EUR'), formatLocale: 'fi-FI' };

	it('is a reimbursement from one participant to another', () => {
		const draft = reimbursementDraft({
			from: 'a',
			to: 'c',
			amount: 1250,
			participants: people,
			today: '2026-04-01',
			title: 'Reimbursement',
			context
		});
		const parsed = expenseFormSchema(context).safeParse(draftInput(draft));
		expect(parsed.success).toBe(true);
		expect(parsed.data).toMatchObject({
			title: 'Reimbursement',
			amount: 1250,
			paidBy: 'a',
			isReimbursement: true,
			splitMode: 'EVENLY',
			paidFor: [{ participant: 'c', shares: 100 }]
		});
	});

	it('brings every balance to zero when all suggestions are recorded', () => {
		const context = { currency: getCurrency('EUR'), formatLocale: 'en-US' };
		const ledger: LedgerExpense[] = [
			{ id: 'e1', amount: 10001, paidBy: 'a', owed: owe(10001, ['a', 'b', 'c', 'd']) },
			{ id: 'e2', amount: 4500, paidBy: 'b', owed: owe(4500, ['b', 'c']) },
			{ id: 'e3', amount: 777, paidBy: 'd', owed: owe(777, ['a', 'b', 'c']) }
		];
		const suggestions = getSuggestedReimbursements(getBalances(ledger));
		expect(suggestions.length).toBeGreaterThan(0);

		for (const suggestion of suggestions) {
			const draft = reimbursementDraft({
				...suggestion,
				participants: people,
				today: '2026-04-01',
				title: 'Reimbursement',
				context
			});
			const values = expenseFormSchema(context).parse(draftInput(draft));
			const id = newRecordId();
			ledger.push({
				id,
				amount: values.amount,
				paidBy: values.paidBy,
				owed: [
					...computeOwed({
						seed: id,
						amount: values.amount,
						splitMode: values.splitMode,
						paidFor: values.paidFor
					})
				].map(([participantId, amount]) => ({ participantId, amount }))
			});
		}

		const settled = getBalances(ledger);
		expect(Object.values(settled).every((b) => b.total === 0)).toBe(true);
		expect(getSuggestedReimbursements(settled)).toEqual([]);
	});
});

function owe(amount: number, ids: string[]) {
	return [
		...computeOwed({
			seed: 'x'.repeat(15),
			amount,
			splitMode: 'EVENLY',
			paidFor: ids.map((participant) => ({ participant, shares: 100 }))
		})
	].map(([participantId, owed]) => ({ participantId, amount: owed }));
}

describe('balancesText', () => {
	const eur = getCurrency('EUR');
	const balances = {
		a: { paid: 0, paidFor: 0, total: 1250 },
		b: { paid: 0, paidFor: 0, total: -500 },
		c: { paid: 0, paidFor: 0, total: -750 }
	};
	const nbsp = (text: string) => text.replace(/[  ]/g, ' ');

	it('lists every balance, then who pays whom', () => {
		const text = balancesText({
			groupName: 'Lisbon',
			rows: balanceRows(balances, people),
			suggestions: getSuggestedReimbursements(balances),
			currency: eur,
			moneyOptions: { formatLocale: 'en-US' }
		});
		expect(text).toBe(
			[
				'Lisbon: balances',
				'A is owed €12.50',
				'B owes €5.00',
				'C owes €7.50',
				'D is settled up',
				'',
				'Suggested reimbursements:',
				'C pays A €7.50',
				'B pays A €5.00'
			].join('\n')
		);
	});

	it('formats amounts in the regional format', () => {
		const text = balancesText({
			groupName: 'Lisbon',
			rows: balanceRows(balances, people.slice(0, 2)),
			suggestions: [{ from: 'b', to: 'a', amount: 123456 }],
			currency: eur,
			moneyOptions: { formatLocale: 'fi-FI' }
		});
		expect(nbsp(text)).toContain('A is owed 12,50 €');
		expect(nbsp(text)).toContain('B pays A 1 234,56 €');
	});

	it('ends with the link to the balances page when given one', () => {
		const text = balancesText({
			groupName: 'Lisbon',
			rows: balanceRows({}, people.slice(0, 1)),
			suggestions: [],
			currency: eur,
			moneyOptions: { formatLocale: 'en-US' },
			url: 'https://split.example/groups/g1/balances'
		});
		expect(text.split('\n').slice(-2)).toEqual(['', 'https://split.example/groups/g1/balances']);
	});

	it('says when everyone is settled up', () => {
		const text = balancesText({
			groupName: 'Lisbon',
			rows: balanceRows({}, people.slice(0, 1)),
			suggestions: [],
			currency: eur,
			moneyOptions: { formatLocale: 'en-US' }
		});
		expect(text).toBe('Lisbon: balances\nA is settled up\n\nEveryone is settled up.');
	});
});
