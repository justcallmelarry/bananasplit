import { describe, expect, it } from 'vitest';
import { getCurrency } from '../currency.js';
import type { ExpenseRow, SeriesRow } from '../db/types.js';
import { expenseFormSchema } from '../schemas.js';
import { computeOwed } from '../splits/index.js';
import { newRecordId } from '../records.js';
import {
	carryAmount,
	changeSplitMode,
	convertedForeign,
	draftFromExpense,
	draftInput,
	newDraft,
	previewOwed,
	receiptDraft,
	setAllIncluded,
	setIncluded,
	splitEvenly,
	splitTotals,
	splittingOptionsOf,
	withForeignCauses,
	type DraftContext,
	type ExpenseDraft
} from './expense-draft.js';

const eur: DraftContext = { currency: getCurrency('EUR'), formatLocale: 'en-US' };
const fi: DraftContext = { currency: getCurrency('EUR'), formatLocale: 'fi-FI' };
const people = (n: number) =>
	Array.from({ length: n }, (_, i) => ({ id: `p${String(i + 1).padStart(14, '0')}` }));

const blank = (n: number, context = eur) =>
	newDraft({
		participants: people(n),
		activeParticipantId: people(n)[1]?.id,
		today: '2026-04-01',
		context
	});

const parse = (draft: ExpenseDraft, context = eur) =>
	expenseFormSchema(context).safeParse(draftInput(draft));

describe('newDraft', () => {
	it('has the active participant pay and everyone share evenly', () => {
		const draft = blank(3);
		expect(draft.paidBy).toBe(people(3)[1].id);
		expect(draft.splitMode).toBe('EVENLY');
		expect(draft.rows.map((r) => r.included)).toEqual([true, true, true]);
		expect(draft.expenseDate).toBe('2026-04-01');
	});

	it('falls back to the first participant without an active one', () => {
		const draft = newDraft({ participants: people(2), today: '2026-04-01', context: eur });
		expect(draft.paidBy).toBe(people(2)[0].id);
	});

	it('applies the saved default split, ignoring participants that are gone', () => {
		const [a, b, c] = people(3);
		const draft = newDraft({
			participants: [a, b],
			today: '2026-04-01',
			context: eur,
			defaults: {
				splitMode: 'BY_SHARES',
				paidFor: [
					{ participant: a.id, shares: 150 },
					{ participant: c.id, shares: 100 }
				]
			}
		});
		expect(draft.splitMode).toBe('BY_SHARES');
		expect(draft.rows).toEqual([
			{ participant: a.id, included: true, shares: '1.5' },
			{ participant: b.id, included: false, shares: '' }
		]);
	});

	it('uses the even split when no saved participant remains', () => {
		const draft = newDraft({
			participants: people(2),
			today: '2026-04-01',
			context: eur,
			defaults: { splitMode: 'BY_PERCENTAGE', paidFor: [{ participant: 'gone', shares: 10000 }] }
		});
		expect(draft.splitMode).toBe('EVENLY');
		expect(draft.rows.every((r) => r.included)).toBe(true);
	});
});

describe('receiptDraft', () => {
	const receipt = {
		amount: 2345,
		categoryId: 'cat000000000001',
		date: '2026-03-04',
		title: 'K-Market',
		documentId: 'doc000000000001'
	};
	const base = { participants: people(3), today: '2026-04-01', context: eur };

	it('fills the title, amount, date and category and attaches the picture', () => {
		const draft = receiptDraft({ ...base, receipt });
		expect(draft).toMatchObject({
			title: 'K-Market',
			amount: '23.45',
			expenseDate: '2026-03-04',
			category: 'cat000000000001',
			carried: { documents: ['doc000000000001'] },
			isReimbursement: false
		});
	});

	it('writes the amount the way the user reads it', () => {
		expect(receiptDraft({ ...base, receipt, context: fi }).amount).toBe('23,45');
	});

	it('keeps the usual defaults for who paid and who shares, and today without a date', () => {
		const blankDraft = newDraft({ ...base, activeParticipantId: people(3)[1].id });
		const draft = receiptDraft({
			...base,
			activeParticipantId: people(3)[1].id,
			receipt: { ...receipt, date: '' }
		});
		expect(draft.expenseDate).toBe('2026-04-01');
		expect(draft.paidBy).toBe(blankDraft.paidBy);
		expect(draft.rows).toEqual(blankDraft.rows);
		expect(draft.splitMode).toBe(blankDraft.splitMode);
	});

	it('passes the form schema once a payer is there', () => {
		expect(parse(receiptDraft({ ...base, receipt })).success).toBe(true);
	});
});

describe('split modes', () => {
	it('changing to BY_PERCENTAGE splits evenly to exactly 100 % for 2..20 participants', () => {
		for (let n = 2; n <= 20; n++) {
			const draft = changeSplitMode(blank(n), 'BY_PERCENTAGE', 'e'.repeat(15), eur);
			const result = parse({ ...draft, title: 'Dinner', amount: '10' });
			expect(result.success, `n=${n}`).toBe(true);
			const sum = result.data!.paidFor.reduce((acc, row) => acc + row.shares, 0);
			expect(sum, `n=${n}`).toBe(10000);
		}
	});

	it('shows percentages in the user locale', () => {
		const draft = changeSplitMode(blank(3, fi), 'BY_PERCENTAGE', 'e'.repeat(15), fi);
		expect(draft.rows.map((r) => r.shares)).toEqual(['33,34', '33,33', '33,33']);
		expect(parse({ ...draft, title: 'Dinner', amount: '10' }, fi).success).toBe(true);
	});

	it('changing to BY_AMOUNT prefills the even split of the amount', () => {
		const id = newRecordId();
		const draft = changeSplitMode({ ...blank(3), amount: '10' }, 'BY_AMOUNT', id, eur);
		const typed = draft.rows.map((r) => r.shares);
		expect(typed.reduce((acc, s) => acc + Number(s), 0)).toBeCloseTo(10, 5);
		expect(parse({ ...draft, title: 'Dinner' }).success).toBe(true);
	});

	it('changing to BY_AMOUNT without a valid amount leaves the shares empty', () => {
		const draft = changeSplitMode(blank(2), 'BY_AMOUNT', 'e'.repeat(15), eur);
		expect(draft.rows.map((r) => r.shares)).toEqual(['', '']);
	});

	it('changing to BY_SHARES gives one share each; back to EVENLY clears them', () => {
		const id = 'e'.repeat(15);
		const shares = changeSplitMode(blank(2), 'BY_SHARES', id, eur);
		expect(shares.rows.map((r) => r.shares)).toEqual(['1', '1']);
		expect(changeSplitMode(shares, 'EVENLY', id, eur).rows.map((r) => r.shares)).toEqual(['', '']);
	});

	it('splitEvenly rebalances the included rows only', () => {
		const id = 'e'.repeat(15);
		let draft = changeSplitMode(blank(3), 'BY_PERCENTAGE', id, eur);
		draft = setIncluded(draft, people(3)[2].id, false, id, eur);
		expect(draft.rows.map((r) => r.shares)).toEqual(['50', '50', '']);
		draft = { ...draft, rows: draft.rows.map((r) => (r.included ? { ...r, shares: '10' } : r)) };
		expect(splitEvenly(draft, id, eur).rows.map((r) => r.shares)).toEqual(['50', '50', '']);
	});

	it('includes and excludes everyone at once', () => {
		const id = 'e'.repeat(15);
		const none = setAllIncluded(blank(3), false, id, eur);
		expect(none.rows.some((r) => r.included)).toBe(false);
		expect(setAllIncluded(none, true, id, eur).rows.every((r) => r.included)).toBe(true);
	});
});

describe('previewOwed', () => {
	it('is null until the amount and shares are valid', () => {
		const id = newRecordId();
		expect(previewOwed(blank(2), id, eur)).toBeNull();
		expect(previewOwed({ ...blank(2), amount: 'abc' }, id, eur)).toBeNull();
		expect(previewOwed({ ...blank(2), amount: '0' }, id, eur)).toBeNull();
		const none = setAllIncluded({ ...blank(2), amount: '5' }, false, id, eur);
		expect(previewOwed(none, id, eur)).toBeNull();
		const mismatch = {
			...changeSplitMode({ ...blank(2), amount: '10' }, 'BY_AMOUNT', id, eur),
			rows: blank(2).rows.map((r) => ({ ...r, shares: '1' }))
		};
		expect(previewOwed(mismatch, id, eur)).toBeNull();
	});

	it('equals what the engine stores for the parsed values, in every mode, for 2..20 people', () => {
		for (let n = 2; n <= 20; n++) {
			const id = newRecordId();
			for (const mode of ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'] as const) {
				let draft = changeSplitMode(
					{ ...blank(n), title: 'Dinner', amount: '100.01' },
					mode,
					id,
					eur
				);
				if (mode === 'BY_SHARES') {
					draft = { ...draft, rows: draft.rows.map((r, i) => ({ ...r, shares: String(i + 1) })) };
				}
				const preview = previewOwed(draft, id, eur);
				const parsed = parse(draft);
				expect(parsed.success, `${mode} n=${n}`).toBe(true);
				const stored = computeOwed({
					seed: id,
					amount: parsed.data!.amount,
					splitMode: parsed.data!.splitMode,
					paidFor: parsed.data!.paidFor
				});
				expect([...preview!], `${mode} n=${n}`).toEqual([...stored]);
				expect([...preview!.values()].reduce((a, b) => a + b, 0)).toBe(10001);
			}
		}
	});

	it('keeps an income negative', () => {
		const preview = previewOwed({ ...blank(2), amount: '-10' }, 'e'.repeat(15), eur);
		expect([...preview!.values()]).toEqual([-500, -500]);
	});
});

describe('draftFromExpense', () => {
	const expense: ExpenseRow = {
		id: 'x'.repeat(15),
		group: 'g',
		expense_date: '2026-03-01',
		title: 'Groceries',
		category: 'c'.repeat(15),
		amount: 12345,
		original_amount: 0,
		original_currency: '',
		conversion_rate: 0,
		paid_by: people(3)[0].id,
		is_reimbursement: false,
		split_mode: 'BY_SHARES',
		notes: 'weekly shop',
		recurrence_rule: 'WEEKLY',
		series: 's'.repeat(15),
		created_by: 'u',
		rev: 1,
		external_source: 'import',
		external_id: 'ext-1',
		created: '',
		updated: '',
		paid_for: [
			{ participant: people(3)[0].id, shares: 150, amount: 7408 },
			{ participant: people(3)[2].id, shares: 100, amount: 4937 }
		]
	};

	it('round-trips through the schema unchanged', () => {
		for (const context of [eur, fi]) {
			const draft = draftFromExpense(expense, people(3), context, { documents: ['d'.repeat(15)] });
			const parsed = parse(draft, context);
			expect(parsed.success).toBe(true);
			expect(parsed.data).toMatchObject({
				expenseDate: '2026-03-01',
				title: 'Groceries',
				category: expense.category,
				amount: 12345,
				paidBy: expense.paid_by,
				splitMode: 'BY_SHARES',
				paidFor: [
					{ participant: people(3)[0].id, shares: 150 },
					{ participant: people(3)[2].id, shares: 100 }
				],
				notes: 'weekly shop',
				recurrenceRule: 'WEEKLY',
				documents: ['d'.repeat(15)],
				originalAmount: undefined
			});
		}
	});

	it('leaves the payer empty and drops the split row of someone who is no longer there', () => {
		const stillHere = people(3).filter((p) => p.id !== expense.paid_by);
		const draft = draftFromExpense(expense, stillHere, eur);
		expect(draft.paidBy).toBe('');
		expect(draft.rows.map((row) => row.participant)).toEqual(stillHere.map((p) => p.id));
		expect(draft.rows.filter((row) => row.included).map((row) => row.participant)).toEqual([
			people(3)[2].id
		]);
		expect(parse(draft, eur).success).toBe(false);
	});

	it('round-trips every split mode and a negative amount', () => {
		const cases: [ExpenseRow['split_mode'], number[]][] = [
			['EVENLY', [100, 100]],
			['BY_PERCENTAGE', [3334, 6666]],
			['BY_AMOUNT', [4000, 8345]]
		];
		for (const [mode, shares] of cases) {
			const row: ExpenseRow = {
				...expense,
				split_mode: mode,
				paid_for: [people(3)[0], people(3)[1]].map((p, i) => ({
					participant: p.id,
					shares: shares[i],
					amount: 0
				}))
			};
			const parsed = parse(draftFromExpense(row, people(3), eur));
			expect(
				parsed.data!.paidFor.map((p) => p.shares),
				mode
			).toEqual(shares);
		}
		const income = draftFromExpense({ ...expense, amount: -500 }, people(3), eur);
		expect(parse(income).data!.amount).toBe(-500);
	});

	it('carries the multi-currency fields', () => {
		const abroad = {
			...expense,
			original_amount: 1000,
			original_currency: 'USD',
			conversion_rate: 0.92
		};
		const parsed = parse(draftFromExpense(abroad, people(3), eur));
		expect(parsed.data).toMatchObject({
			originalAmount: 1000,
			originalCurrency: 'USD',
			conversionRate: 0.92
		});
	});

	it('reads the other currency back from a stored expense and parses to the stored values', () => {
		const abroad = {
			...expense,
			original_amount: 1500,
			original_currency: 'JPY',
			conversion_rate: 0.0064
		};
		const draft = draftFromExpense(abroad, people(3), fi);
		expect(draft.foreign).toEqual({ currency: 'JPY', amount: '1500', rate: '0,0064' });
		expect(parse(draft, fi).data).toMatchObject({
			originalAmount: 1500,
			originalCurrency: 'JPY',
			conversionRate: 0.0064
		});
	});

	it('is nothing for an expense in the group currency', () => {
		expect(draftFromExpense(expense, people(3), eur).foreign).toEqual({
			currency: '',
			amount: '',
			rate: ''
		});
	});

	it('does not carry documents into a duplicate', () => {
		const draft = draftFromExpense(expense, people(3), eur, {
			documents: ['d'.repeat(15)],
			duplicate: { today: '2026-12-16' }
		});
		expect(draft.carried.documents).toEqual([]);
		expect(draft.title).toBe('Groceries');
	});

	it('dates a duplicate today, without repeating, and leaves its rate to be looked up', () => {
		const abroad: ExpenseRow = {
			...expense,
			expense_date: '2026-01-05',
			recurrence_rule: 'MONTHLY',
			original_amount: 1000,
			original_currency: 'USD',
			conversion_rate: 0.92
		};
		const draft = draftFromExpense(abroad, people(3), eur, { duplicate: { today: '2026-12-16' } });
		expect(draft.expenseDate).toBe('2026-12-16');
		expect(draft.recurrenceRule).toBe('NONE');
		expect(draft.foreign).toEqual({ currency: 'USD', amount: '10.00', rate: '' });
		expect(draft.amount).toBe(draftFromExpense(abroad, people(3), eur).amount);

		const edited = draftFromExpense(abroad, people(3), eur);
		expect(edited.expenseDate).toBe('2026-01-05');
		expect(edited.recurrenceRule).toBe('MONTHLY');
		expect(edited.foreign.rate).not.toBe('');
	});

	it('shows the last date of the series on its latest occurrence only, and sends it (bananasplit#164)', () => {
		const monthly: ExpenseRow = { ...expense, recurrence_rule: 'MONTHLY', series: 's1' };
		const series: SeriesRow = {
			id: 's1',
			group: 'g',
			rule: 'MONTHLY',
			anchor_day: 1,
			next_date: '2026-04-01',
			status: 'active',
			last_expense: monthly.id,
			occurrences: 3,
			created_by: '',
			ended_at: '',
			end_date: '2026-12-01',
			rev: 1,
			created: '',
			updated: ''
		};
		const latest = draftFromExpense(monthly, people(3), eur, { series });
		expect(latest.recurrenceEndDate).toBe('2026-12-01');
		expect(parse(latest).data?.recurrenceEndDate).toBe('2026-12-01');

		for (const other of [
			{ ...series, last_expense: 'someoneelse0000' },
			{ ...series, status: 'ended' as const },
			{ ...series, end_date: '' }
		]) {
			expect(draftFromExpense(monthly, people(3), eur, { series: other }).recurrenceEndDate).toBe(
				''
			);
		}
		const copy = draftFromExpense(monthly, people(3), eur, {
			series,
			duplicate: { today: '2026-12-16' }
		});
		expect(copy.recurrenceEndDate).toBe('');
	});

	it('checks the last date and drops it from an expense that does not repeat', () => {
		const draft = {
			...blank(2),
			expenseDate: '2026-03-01',
			title: 'Gym',
			amount: '30',
			recurrenceRule: 'WEEKLY' as const
		};
		expect(parse({ ...draft, recurrenceEndDate: '2026-03-08' }).data?.recurrenceEndDate).toBe(
			'2026-03-08'
		);
		expect(parse({ ...draft, recurrenceEndDate: '2026-03-07' }).error?.issues[0]).toMatchObject({
			message: 'endBeforeNext',
			path: ['recurrenceEndDate']
		});
		expect(
			parse({ ...draft, recurrenceRule: 'NONE', recurrenceEndDate: '2026-03-07' }).data
				?.recurrenceEndDate
		).toBe('');
	});

	it('leaves out a participant who left the group', () => {
		const draft = draftFromExpense(expense, [people(3)[0], people(3)[1]], eur);
		expect(draft.rows.filter((r) => r.included).map((r) => r.participant)).toEqual([
			people(3)[0].id
		]);
	});
});

describe('splittingOptionsOf', () => {
	it('keeps the mode and the stored weights', () => {
		const paidFor = [{ participant: 'a', shares: 100 }];
		expect(splittingOptionsOf({ splitMode: 'EVENLY', paidFor })).toEqual({
			splitMode: 'EVENLY',
			paidFor
		});
	});
});

describe('splitTotals', () => {
	it('is null for the modes without a sum', () => {
		expect(splitTotals(blank(2), eur)).toBeNull();
		expect(
			splitTotals(changeSplitMode(blank(2), 'BY_SHARES', 'e'.repeat(15), eur), eur)
		).toBeNull();
	});

	it('sums percentages in basis points against 100 %', () => {
		const draft = changeSplitMode(blank(3), 'BY_PERCENTAGE', 'e'.repeat(15), eur);
		expect(splitTotals(draft, eur)).toEqual({ sum: 10000, target: 10000 });
		const edited = {
			...draft,
			rows: draft.rows.map((r, i) => (i === 0 ? { ...r, shares: '10' } : r))
		};
		expect(splitTotals(edited, eur)).toEqual({ sum: 1000 + 3333 + 3333, target: 10000 });
	});

	it('sums amounts against the absolute amount, ignoring invalid text', () => {
		let draft = changeSplitMode({ ...blank(2), amount: '-10' }, 'BY_AMOUNT', 'e'.repeat(15), eur);
		draft = { ...draft, rows: draft.rows.map((r, i) => (i === 1 ? { ...r, shares: 'x' } : r)) };
		expect(splitTotals(draft, eur)).toEqual({ sum: 500, target: 1000 });
		expect(splitTotals({ ...draft, amount: '' }, eur)?.target).toBeNull();
	});
});

describe('convertedForeign', () => {
	const abroad = (fields: Partial<ExpenseDraft['foreign']>, reimbursement = false) => ({
		...blank(2),
		isReimbursement: reimbursement,
		foreign: { currency: 'USD', amount: '', rate: '', ...fields }
	});

	it('is empty for an expense in the group currency', () => {
		expect(convertedForeign({ ...blank(2), amount: '12' }, eur)).toBe('');
	});

	it('gives the group amount for what was typed in the other currency', () => {
		const draft = abroad({ amount: '100', rate: '0.9234' });
		expect(convertedForeign(draft, eur)).toBe('92.34');
		expect(convertedForeign(abroad({ amount: '100', rate: '0,9234' }), fi)).toBe('92,34');
	});

	it('gives the amount to transfer for a reimbursement, whose group amount is fixed', () => {
		const draft = { ...abroad({ rate: '0.9234' }, true), amount: '92.34' };
		expect(convertedForeign(draft, eur)).toBe('100.00');
	});

	it('is empty while the amount or the rate is not usable', () => {
		expect(convertedForeign(abroad({ amount: '', rate: '0.9' }), eur)).toBe('');
		expect(convertedForeign(abroad({ amount: '100', rate: '' }), eur)).toBe('');
		expect(convertedForeign(abroad({ amount: '100', rate: '0' }), eur)).toBe('');
		expect(convertedForeign(abroad({ amount: 'x', rate: '1' }), eur)).toBe('');
	});

	it('uses the other currency’s own decimals', () => {
		const draft = abroad({ currency: 'JPY', amount: '1500', rate: '0.0064' });
		expect(convertedForeign(draft, eur)).toBe('9.60');
	});
});

describe('carryAmount', () => {
	const [usd, jpy, kwd] = ['USD', 'JPY', 'KWD'].map((code) => getCurrency(code));

	it('keeps the number when the field changes currency', () => {
		expect(carryAmount('250', getCurrency('EUR'), usd, 'en-US')).toBe('250.00');
		expect(carryAmount('1500', jpy, usd, 'en-US')).toBe('1500.00');
		expect(carryAmount('12.5', usd, kwd, 'en-US')).toBe('12.500');
		expect(carryAmount('12,50', usd, jpy, 'fi-FI')).toBe('12,50');
		expect(carryAmount('12,00', usd, jpy, 'fi-FI')).toBe('12');
	});

	it('leaves text it cannot carry as it is', () => {
		expect(carryAmount('', usd, jpy, 'en-US')).toBe('');
		expect(carryAmount('abc', usd, jpy, 'en-US')).toBe('abc');
	});
});

describe('withForeignCauses', () => {
	const abroad = (foreign: Partial<ExpenseDraft['foreign']>): ExpenseDraft => ({
		...blank(2),
		foreign: { currency: 'USD', amount: '', rate: '', ...foreign }
	});

	it('moves the amount error to what the amount is calculated from', () => {
		expect(withForeignCauses(abroad({}), { amount: 'amountRequired', title: 'min2' })).toEqual({
			originalAmount: 'originalAmountRequired',
			conversionRate: 'conversionRateRequired',
			title: 'min2'
		});
		expect(withForeignCauses(abroad({ amount: '10' }), { amount: 'amountRequired' })).toEqual({
			conversionRate: 'conversionRateRequired'
		});
	});

	it('leaves an error that is not about a missing input, and other expenses, alone', () => {
		const errors = { amount: 'amountNotZero' };
		expect(withForeignCauses(abroad({ amount: '0', rate: '1' }), errors)).toBe(errors);
		expect(withForeignCauses(blank(2), errors)).toBe(errors);
		expect(
			withForeignCauses({ ...abroad({}), isReimbursement: true }, { amount: 'amountRequired' })
		).toEqual({ amount: 'amountRequired' });
	});
});
