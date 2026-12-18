import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { i18n } from '../i18n/index.svelte.js';
import type { ExpenseRow, SeriesRow } from '../db/types.js';
import { expenseRow } from '../repo/test-support.js';
import {
	buildRecurringRows,
	cadenceOf,
	cadenceText,
	filterSeries,
	hasMissedPeriods,
	isOnlineOnly,
	recurringCostSummary,
	seriesActions,
	seriesCounts,
	seriesErrorMessage,
	sortSeries,
	type RecurringRow
} from './recurring-list.js';

const STAMP = '2026-01-01 00:00:00.000Z';
const TODAY = '2026-12-10';

const series = (id: string, fields: Partial<SeriesRow> = {}): SeriesRow => ({
	id,
	group: 'g1',
	rule: 'MONTHLY',
	anchor_day: 5,
	next_date: '2027-01-05',
	status: 'active',
	last_expense: `e-${id}`,
	occurrences: 3,
	created_by: 'u1',
	ended_at: '',
	end_date: '',
	rev: 1,
	created: STAMP,
	updated: STAMP,
	...fields
});

const template = (id: string, fields: Partial<ExpenseRow> = {}): ExpenseRow => ({
	...expenseRow(`e-${id}`, 'g1', 'alice', 1000, ['alice', 'bob'], '2026-12-05'),
	title: `Title ${id}`,
	series: id,
	...fields
});

const participants = [
	{ id: 'alice', name: 'Alice', user: 'u1' },
	{ id: 'bob', name: 'Bob', user: '' }
];

function rows(entries: SeriesRow[], expenses: ExpenseRow[]): RecurringRow[] {
	return buildRecurringRows({
		series: entries,
		expenses,
		participants,
		today: TODAY,
		unknownTitle: 'Deleted expense'
	});
}

describe('buildRecurringRows', () => {
	it('takes title, amount, dates and people from the latest occurrence', () => {
		const [row] = rows([series('a')], [template('a', { amount: 1234 })]);
		expect(row).toMatchObject({
			title: 'Title a',
			amount: 1234,
			lastDate: '2026-12-05',
			nextDate: '2027-01-05',
			createdBy: 'Alice',
			overdue: false
		});
		expect(row.paidFor).toMatchObject({ kind: 'paidBy', payer: 'Alice' });
	});

	it('hides the next date unless the series is active', () => {
		const [paused] = rows([series('a', { status: 'paused', next_date: '' })], [template('a')]);
		expect(paused.nextDate).toBe('');
		const [ended] = rows(
			[series('a', { status: 'ended', next_date: '2027-01-05' })],
			[template('a')]
		);
		expect(ended.nextDate).toBe('');
	});

	it('gives the end date of a series that has not ended (bananasplit#164)', () => {
		const ends = (fields: Partial<SeriesRow>) =>
			rows([series('a', fields)], [template('a')])[0].endDate;
		expect(ends({})).toBe('');
		expect(ends({ end_date: '2027-06-30' })).toBe('2027-06-30');
		expect(ends({ end_date: '2027-06-30', status: 'paused' })).toBe('2027-06-30');
		expect(ends({ end_date: '2027-06-30', status: 'ended' })).toBe('');
	});

	it('flags an active series that is due', () => {
		const [row] = rows([series('a', { next_date: TODAY })], [template('a')]);
		expect(row.overdue).toBe(true);
	});

	it('copes with a series whose latest occurrence is gone', () => {
		const [row] = rows([series('a', { status: 'ended', last_expense: '' })], []);
		expect(row).toMatchObject({
			title: 'Deleted expense',
			amount: null,
			template: null,
			paidFor: null,
			lastDate: ''
		});
	});

	it('does not name a creator who has no participant', () => {
		const [row] = rows([series('a', { created_by: 'someone-else' })], [template('a')]);
		expect(row.createdBy).toBeNull();
	});
});

describe('counts, filter and sort', () => {
	const all = rows(
		[
			series('a', { next_date: '2027-02-01' }),
			series('b', { next_date: '2027-01-01' }),
			series('c', { status: 'paused', next_date: '' }),
			series('d', { status: 'ended', next_date: '' })
		],
		[
			template('a', { title: 'Rent', amount: 90000 }),
			template('b', { title: 'Gym', amount: 3000 }),
			template('c', { title: 'Cleaner', amount: 5000 }),
			template('d', { title: 'Old', amount: 100 })
		]
	);

	it('counts each status and all of them', () => {
		expect(seriesCounts(all)).toEqual({ active: 2, paused: 1, ended: 1, all: 4 });
	});

	it('filters by status', () => {
		expect(filterSeries(all, 'active').map((r) => r.title)).toEqual(['Rent', 'Gym']);
		expect(filterSeries(all, 'paused').map((r) => r.title)).toEqual(['Cleaner']);
		expect(filterSeries(all, 'all')).toHaveLength(4);
	});

	it('sorts by next occurrence with those that have none last', () => {
		expect(sortSeries(all, 'next').map((r) => r.title)).toEqual(['Gym', 'Rent', 'Cleaner', 'Old']);
	});

	it('sorts by name and by amount, largest first', () => {
		expect(sortSeries(all, 'name').map((r) => r.title)).toEqual(['Cleaner', 'Gym', 'Old', 'Rent']);
		expect(sortSeries(all, 'amount').map((r) => r.title)).toEqual([
			'Rent',
			'Cleaner',
			'Gym',
			'Old'
		]);
	});

	it('puts a series without an amount last when sorting by amount', () => {
		const withGap = [...all, ...rows([series('e', { status: 'ended', last_expense: '' })], [])];
		expect(sortSeries(withGap, 'amount').at(-1)?.title).toBe('Deleted expense');
	});
});

describe('recurringCostSummary', () => {
	it('normalises only the active series, in integer minor units', () => {
		const entries = [
			series('w', { rule: 'WEEKLY' }),
			series('m', { rule: 'MONTHLY' }),
			series('y', { rule: 'YEARLY' }),
			series('p', { rule: 'MONTHLY', status: 'paused' })
		];
		const summary = recurringCostSummary(
			rows(entries, [
				template('w', { amount: 1000 }),
				template('m', { amount: 2000 }),
				template('y', { amount: 12000 }),
				template('p', { amount: 99999 })
			])
		);
		// weekly 1000 x 487/112 = 4348.2 -> with 2000 and 12000/12 = 1000
		expect(summary.count).toBe(3);
		expect(summary.monthly).toBe(Math.round((1000 * 487) / 112 + 2000 + 1000));
		expect(Number.isInteger(summary.monthly)).toBe(true);
		expect(summary.yearly).toBe(Math.round((1000 * 1461) / 28 + 2000 * 12 + 12000));
	});

	it('is zero without active series', () => {
		expect(recurringCostSummary([])).toEqual({ count: 0, monthly: 0, yearly: 0 });
	});
});

describe('hasMissedPeriods', () => {
	it('is true when the occurrence after the latest is already in the past', () => {
		const [row] = rows(
			[series('a', { status: 'paused', next_date: '' })],
			[template('a', { expense_date: '2026-10-05' })]
		);
		expect(hasMissedPeriods(row, TODAY)).toBe(true);
	});

	it('is false when nothing would be created', () => {
		const [row] = rows(
			[series('a', { status: 'paused', next_date: '' })],
			[template('a', { expense_date: '2026-12-05' })]
		);
		expect(hasMissedPeriods(row, TODAY)).toBe(false);
	});

	it('is false without a template', () => {
		const [row] = rows([series('a', { last_expense: '' })], []);
		expect(hasMissedPeriods(row, TODAY)).toBe(false);
	});
});

describe('seriesActions', () => {
	const actionsFor = (status: SeriesRow['status'], withTemplate = true) => {
		const [row] = rows(
			[series('a', { status, last_expense: withTemplate ? 'e-a' : '' })],
			withTemplate ? [template('a')] : []
		);
		return seriesActions(row);
	};

	it('offers pause and stop to an active series', () => {
		expect(actionsFor('active')).toEqual(['edit', 'occurrences', 'pause', 'stop']);
	});

	it('offers resume and stop to a paused one', () => {
		expect(actionsFor('paused')).toEqual(['edit', 'occurrences', 'resume', 'stop']);
	});

	it('offers nothing that changes an ended one', () => {
		expect(actionsFor('ended')).toEqual(['edit', 'occurrences']);
	});

	it('cannot edit a series without a template', () => {
		expect(actionsFor('ended', false)).toEqual(['occurrences']);
	});

	it('marks the schedule changes as needing a connection', () => {
		expect(
			['edit', 'occurrences', 'pause', 'resume', 'stop'].filter((a) => isOnlineOnly(a as never))
		).toEqual(['pause', 'resume', 'stop']);
	});
});

describe('cadence', () => {
	it('says it in words', () => {
		const text = (rule: SeriesRow['rule'], anchor: number, last: string) =>
			cadenceText(cadenceOf({ rule, anchor_day: anchor }, last));
		expect(text('DAILY', 0, '2026-12-05')).toBe('Every day');
		expect(text('WEEKLY', 0, '2026-12-05')).toBe('Every week');
		expect(text('MONTHLY', 31, '2026-11-30')).toBe('Every month on the 31st');
		expect(text('YEARLY', 29, '2028-02-29')).toBe('Every year on 29 Feb');
	});

	it('names the month in the interface language, whatever the regional format is', async () => {
		await i18n.activate('fi');
		try {
			expect(cadenceText(cadenceOf({ rule: 'YEARLY', anchor_day: 29 }, '2028-02-29'))).toContain(
				'helmi'
			);
		} finally {
			await i18n.activate('en-US');
		}
	});

	it('falls back to the plain phrase when the anchor is missing', () => {
		expect(cadenceText(cadenceOf({ rule: 'MONTHLY', anchor_day: 0 }, '2026-12-05'))).toBe(
			'Every month'
		);
		expect(cadenceText(cadenceOf({ rule: 'YEARLY', anchor_day: 5 }, ''))).toBe('Every year');
	});
});

describe('seriesErrorMessage', () => {
	const failure = (status: number, data: object = {}) =>
		new ClientResponseError({ status, response: { data } });

	it('explains the cases the server reports', () => {
		expect(seriesErrorMessage(failure(409, { status: { code: 'ended' } }), 'x')).toMatch(/ended/);
		expect(seriesErrorMessage(failure(409, { status: { code: 'empty' } }), 'x')).toMatch(
			/no expense/
		);
		expect(seriesErrorMessage(failure(404), 'x')).toMatch(/no longer exists/);
		expect(seriesErrorMessage(failure(429), 'x')).toMatch(/Too many/);
		expect(seriesErrorMessage(failure(0), 'x')).toMatch(/offline/);
		expect(seriesErrorMessage(failure(500), 'fallback')).toBe('fallback');
	});
});
