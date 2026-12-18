import { describe, expect, it } from 'vitest';
import type { CategoryRow, ExpenseRow, SeriesRow } from '../db/types.js';
import { expenseRow, group, participant } from '../repo/test-support.js';
import { buildCsv, buildJson, owedColumn, type ExportData } from './expense-export.js';

const STAMP = '2026-01-01 00:00:00.000Z';

const category: CategoryRow = {
	id: 'cat1',
	key: 'food-and-drink.groceries',
	grouping: 'Food and Drink',
	name: 'Groceries',
	sort_order: 1,
	spliit_id: 1
};

const series: SeriesRow = {
	id: 's1',
	group: 'g1',
	rule: 'MONTHLY',
	anchor_day: 5,
	next_date: '2026-04-05',
	status: 'paused',
	last_expense: 'e3',
	occurrences: 3,
	created_by: 'u1',
	ended_at: '',
	end_date: '',
	rev: 1,
	created: STAMP,
	updated: STAMP
};

function data(overrides: Partial<ExportData> = {}): ExportData {
	const participants = [
		participant('Ada', 'g1', 'u1'),
		participant('Bo', 'g1'),
		participant('Cy', 'g1')
	];
	return {
		group: group('g1'),
		participants,
		categories: [category],
		expenses: [
			expenseRow('e1', 'g1', 'Ada', 1000, ['Ada', 'Bo', 'Cy'], '2026-03-02'),
			expenseRow('e2', 'g1', 'Bo', 1, ['Ada', 'Bo', 'Cy'], '2026-03-01')
		],
		series: [],
		activities: [],
		...overrides
	};
}

/** Reads the CSV back with the quoting rules the writer uses. */
function parse(csv: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let quoted = false;
	const text = csv.replace(/^﻿/, '');
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				cell += '"';
				i++;
			} else if (char === '"') quoted = false;
			else cell += char;
		} else if (char === '"') quoted = true;
		else if (char === ',') {
			row.push(cell);
			cell = '';
		} else if (char === '\r' && text[i + 1] === '\n') {
			row.push(cell);
			rows.push(row);
			row = [];
			cell = '';
			i++;
		} else cell += char;
	}
	return rows;
}

const records = (csv: string) => {
	const [header, ...rows] = parse(csv);
	return rows.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
};

describe('buildCsv', () => {
	it('has one row per expense, newest first as given, with a column per participant', () => {
		const rows = records(buildCsv(data()));
		expect(rows.map((r) => r.id)).toEqual(['e1', 'e2']);
		expect(rows[0]).toMatchObject({
			date: '2026-03-02',
			title: 'Expense e1',
			amount: '10.00',
			currency: 'USD',
			paid_by: 'Ada',
			reimbursement: 'false',
			split_mode: 'EVENLY',
			recurrence: 'NONE'
		});
		expect(Object.keys(rows[0]).slice(-3)).toEqual([
			owedColumn('Ada'),
			owedColumn('Bo'),
			owedColumn('Cy')
		]);
	});

	it('writes the stored owed amounts, and they add up to the expense amount on every row', () => {
		const input = data({
			expenses: [
				expenseRow('e1', 'g1', 'Ada', 1000, ['Ada', 'Bo', 'Cy']),
				expenseRow('e2', 'g1', 'Bo', 1, ['Ada', 'Bo', 'Cy']),
				expenseRow('e3', 'g1', 'Cy', 10001, ['Bo', 'Cy']),
				expenseRow('e4', 'g1', 'Ada', 7, ['Ada'])
			]
		});
		const rows = records(buildCsv(input));
		const owedOf = (id: string) => {
			const row = rows.find((r) => r.id === id)!;
			return ['Ada', 'Bo', 'Cy'].map((name) => row[owedColumn(name)]);
		};
		expect(owedOf('e1')).toEqual(['3.34', '3.33', '3.33']);
		expect(owedOf('e3')).toEqual(['', '50.01', '50.00']);
		expect(owedOf('e4')).toEqual(['0.07', '', '']);
		expect(owedOf('e2').filter((cell) => cell === '0.01')).toHaveLength(1);
		for (const row of rows) {
			const cents = ['Ada', 'Bo', 'Cy']
				.map((name) => row[owedColumn(name)])
				.filter((cell) => cell !== '')
				.reduce((sum, cell) => sum + Math.round(Number(cell) * 100), 0);
			expect(cents).toBe(Math.round(Number(row.amount) * 100));
		}
	});

	it('uses the currency digits: no decimals for yen, three for dinars', () => {
		const yen = data({
			group: { ...group('g1'), currency: '¥', currency_code: 'JPY' },
			expenses: [expenseRow('e1', 'g1', 'Ada', 1500, ['Ada', 'Bo'])]
		});
		expect(records(buildCsv(yen))[0]).toMatchObject({ amount: '1500', currency: 'JPY' });
		const dinar = data({
			group: { ...group('g1'), currency: 'د.ك', currency_code: 'KWD' },
			expenses: [expenseRow('e1', 'g1', 'Ada', 1500, ['Ada', 'Bo'])]
		});
		expect(records(buildCsv(dinar))[0]).toMatchObject({ amount: '1.500' });
	});

	it('names a custom currency by its symbol', () => {
		const custom = data({ group: { ...group('g1'), currency: 'pts', currency_code: '' } });
		expect(records(buildCsv(custom))[0].currency).toBe('pts');
	});

	it('writes the category, the original amount and the rate when set, and leaves them empty otherwise', () => {
		const foreign: ExpenseRow = {
			...expenseRow('e1', 'g1', 'Ada', 1000, ['Ada', 'Bo']),
			category: 'cat1',
			original_amount: 12000,
			original_currency: 'JPY',
			conversion_rate: 0.0083
		};
		const [withOriginal, plain] = records(
			buildCsv(data({ expenses: [foreign, expenseRow('e2', 'g1', 'Ada', 500, ['Ada'])] }))
		);
		expect(withOriginal).toMatchObject({
			category_group: 'Food and Drink',
			category: 'Groceries',
			original_amount: '12000',
			original_currency: 'JPY',
			conversion_rate: '0.0083'
		});
		expect(plain).toMatchObject({
			category_group: '',
			category: '',
			original_amount: '',
			original_currency: '',
			conversion_rate: ''
		});
	});

	it('marks reimbursements, recurring occurrences with their series, and external references', () => {
		const occurrence: ExpenseRow = {
			...expenseRow('e3', 'g1', 'Ada', 800, ['Ada', 'Bo']),
			recurrence_rule: 'MONTHLY',
			series: 's1',
			is_reimbursement: false
		};
		const payback: ExpenseRow = {
			...expenseRow('e4', 'g1', 'Bo', 400, ['Ada']),
			is_reimbursement: true,
			external_source: 'bank',
			external_id: 'tx-9'
		};
		const [recurring, reimbursement] = records(
			buildCsv(data({ expenses: [occurrence, payback], series: [series] }))
		);
		expect(recurring).toMatchObject({
			recurrence: 'MONTHLY',
			series_id: 's1',
			series_status: 'paused',
			external_source: '',
			external_id: ''
		});
		expect(reimbursement).toMatchObject({
			reimbursement: 'true',
			series_id: '',
			series_status: '',
			external_source: 'bank',
			external_id: 'tx-9'
		});
	});

	it('neutralises formulas in every text field, but never in amounts', () => {
		const nasty: ExpenseRow = {
			...expenseRow('e1', 'g1', 'Ada', 1000, ['Ada']),
			title: '=HYPERLINK("http://evil")',
			notes: '+cmd',
			external_id: '@x'
		};
		const input = data({
			participants: [participant('Ada', 'g1'), { ...participant('Bo', 'g1'), name: '=Bo' }],
			expenses: [nasty, { ...expenseRow('e2', 'g1', 'Ada', 500, ['Ada']), is_reimbursement: false }]
		});
		const csv = buildCsv(input);
		const [first] = records(csv);
		expect(first.title).toBe(`'=HYPERLINK("http://evil")`);
		expect(first.notes).toBe("'+cmd");
		expect(first.external_id).toBe("'@x");
		expect(first.amount).toBe('10.00');
		expect(parse(csv)[0]).toContain('owed: =Bo');
	});

	it('starts with the expense number, empty for one the server has not numbered yet', () => {
		const base = data();
		const rows = records(
			buildCsv({ ...base, expenses: [{ ...base.expenses[0], number: 41 }, base.expenses[1]] })
		);
		expect(Object.keys(rows[0])[0]).toBe('number');
		expect(rows.map((r) => r.number)).toEqual(['41', '']);
	});

	it('writes only a header for a group without expenses', () => {
		expect(parse(buildCsv(data({ expenses: [] })))).toHaveLength(1);
	});

	it('keeps commas, quotes and line breaks in text inside their cell', () => {
		const input = data({
			expenses: [
				{
					...expenseRow('e1', 'g1', 'Ada', 1000, ['Ada']),
					title: 'Dinner, "the big one"',
					notes: 'line 1\nline 2'
				}
			]
		});
		expect(records(buildCsv(input))[0]).toMatchObject({
			title: 'Dinner, "the big one"',
			notes: 'line 1\nline 2'
		});
	});
});

describe('buildJson', () => {
	const parsed = (input: ExportData) => JSON.parse(buildJson(input, '2026-12-12T10:00:00.000Z'));

	it('describes the format, the group and its participants', () => {
		const json = parsed(data());
		expect(json).toMatchObject({
			format: 'bananasplit-export',
			version: 1,
			exportedAt: '2026-12-12T10:00:00.000Z',
			group: {
				id: 'g1',
				name: 'Group g1',
				information: '',
				currency: '$',
				currencyCode: 'USD',
				currencyDecimalDigits: 2
			}
		});
		expect(json.participants).toEqual([
			{ id: 'Ada', name: 'Ada' },
			{ id: 'Bo', name: 'Bo' },
			{ id: 'Cy', name: 'Cy' }
		]);
	});

	it('keeps amounts in minor units and every participant share', () => {
		const [expense] = parsed(data()).expenses;
		expect(expense).toMatchObject({
			id: 'e1',
			expenseDate: '2026-03-02',
			amount: 1000,
			paidById: 'Ada',
			isReimbursement: false,
			splitMode: 'EVENLY',
			recurrenceRule: 'NONE',
			category: null,
			originalAmount: null,
			originalCurrency: null,
			conversionRate: null,
			seriesId: null,
			externalSource: '',
			externalId: ''
		});
		expect(expense.paidFor).toEqual([
			{ participantId: 'Ada', shares: 100, amount: 334 },
			{ participantId: 'Bo', shares: 100, amount: 333 },
			{ participantId: 'Cy', shares: 100, amount: 333 }
		]);
	});

	it('includes categories, foreign amounts, series and activities', () => {
		const foreign: ExpenseRow = {
			...expenseRow('e1', 'g1', 'Ada', 1000, ['Ada']),
			category: 'cat1',
			original_amount: 12000,
			original_currency: 'JPY',
			conversion_rate: 0.0083,
			series: 's1',
			number: 7
		};
		const json = parsed(
			data({
				expenses: [foreign],
				series: [series],
				activities: [
					{
						id: 'a1',
						group: 'g1',
						user: 'u1',
						time: STAMP,
						activity_type: 'CREATE_EXPENSE',
						participant: 'Ada',
						actor_name: '',
						expense: 'e1',
						expense_number: 7,
						series: '',
						data: 'Dinner'
					}
				]
			})
		);
		expect(json.expenses[0]).toMatchObject({
			category: { key: 'food-and-drink.groceries', grouping: 'Food and Drink', name: 'Groceries' },
			originalAmount: 12000,
			originalCurrency: 'JPY',
			conversionRate: 0.0083,
			seriesId: 's1',
			number: 7
		});
		expect(json.recurringSeries).toEqual([
			{
				id: 's1',
				rule: 'MONTHLY',
				status: 'paused',
				nextDate: '2026-04-05',
				anchorDay: 5,
				lastExpenseId: 'e3',
				occurrences: 3,
				endedAt: null
			}
		]);
		expect(json.activities).toEqual([
			{
				id: 'a1',
				time: STAMP,
				type: 'CREATE_EXPENSE',
				participantId: 'Ada',
				expenseId: 'e1',
				expenseNumber: 7,
				seriesId: null,
				data: 'Dinner'
			}
		]);
	});

	it('ends with a newline', () => {
		expect(buildJson(data(), 'now').endsWith('}\n')).toBe(true);
	});
});
