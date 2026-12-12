import { describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/spliit-export.json' with { type: 'json' };
import expected from '../../../tests/fixtures/spliit-export.expected.json' with { type: 'json' };
import { computeOwed } from '../splits/engine.js';
import {
	categoryLookupKey,
	expenseBody,
	MAX_IMPORT_EXPENSES,
	parseSpliitExport,
	spliitOwed,
	summarize,
	type ImportDirectory,
	type SpliitExport
} from './spliit.js';

const clone = () => structuredClone(fixture) as typeof fixture & Record<string, unknown>;

function parsed(raw: unknown = fixture): { data: SpliitExport; rejected: unknown[] } {
	const result = parseSpliitExport(raw);
	if (!result.ok) throw new Error(result.error);
	return result;
}

const directory = (): ImportDirectory => ({
	participants: new Map(fixture.participants.map((p) => [p.id, `ours-${p.name}`])),
	categories: new Map([[categoryLookupKey('Food and Drink', 'Groceries'), 'cat-groceries']])
});

describe('parseSpliitExport', () => {
	it('reads the group, its people and every expense of a real export', () => {
		const { data, rejected } = parsed();
		expect(rejected).toEqual([]);
		expect(data).toMatchObject({
			name: 'Ski trip',
			currency: '€',
			currencyCode: 'EUR',
			activities: 3
		});
		expect(data.participants).toHaveLength(4);
		expect(data.expenses).toHaveLength(13);
		const souvenirs = data.expenses.find((e) => e.title === 'Souvenirs')!;
		expect(souvenirs).toMatchObject({
			expenseDate: '2026-01-10',
			originalAmount: 5000,
			originalCurrency: 'USD',
			conversionRate: 0.9234
		});
		const snacks = data.expenses.find((e) => e.title === 'Snacks')!;
		expect(snacks).toMatchObject({ categoryGrouping: '', categoryName: '', notes: '' });
	});

	it.each([null, 'text', 7, [], {}, { name: 'x' }])('refuses %j as not an export', (raw) => {
		expect(parseSpliitExport(raw)).toEqual({ ok: false, error: 'notAnExport' });
	});

	it('refuses participants that are not {id, name}', () => {
		const raw = clone();
		raw.participants = [{ id: 'a' }] as never;
		expect(parseSpliitExport(raw)).toEqual({ ok: false, error: 'notAnExport' });
	});

	it('needs at least one participant', () => {
		const raw = clone();
		raw.participants = [];
		expect(parseSpliitExport(raw)).toEqual({ ok: false, error: 'noParticipants' });
	});

	it('refuses an export with too many expenses before looking at them', () => {
		const raw = clone();
		raw.expenses = Array.from({ length: MAX_IMPORT_EXPENSES + 1 }, () => ({})) as never;
		expect(parseSpliitExport(raw)).toEqual({ ok: false, error: 'tooManyExpenses' });
	});

	it('sets aside expenses that cannot be read, keeping their place in the export', () => {
		const raw = clone();
		const rows = raw.expenses as Record<string, unknown>[];
		rows[1] = { ...rows[1], amount: 'lots' };
		rows[2] = { ...rows[2], expenseDate: 'soon' };
		rows[3] = null as never;
		rows[4] = { ...rows[4], paidFor: [{ participantId: 'x' }] };
		const { data, rejected } = parsed(raw);
		expect(data.expenses).toHaveLength(9);
		expect(rejected).toMatchObject([
			{ index: 1, errors: { amount: 'invalid' } },
			{ index: 2, errors: { expenseDate: 'invalidDate' } },
			{ index: 3, id: '' },
			{ index: 4, errors: { paidFor: 'invalid' } }
		]);
		expect(data.expenses.map((e) => e.index)).not.toContain(1);
	});

	it('takes a rate as a number or as the decimal string Prisma sends', () => {
		const raw = clone();
		const rows = raw.expenses as Record<string, unknown>[];
		rows[0].conversionRate = '1.25';
		rows[1].conversionRate = 2;
		rows[2].conversionRate = 'abc';
		const { data, rejected } = parsed(raw);
		expect(data.expenses[0].conversionRate).toBe(1.25);
		expect(data.expenses[1].conversionRate).toBe(2);
		expect(rejected).toMatchObject([{ index: 2, errors: { conversionRate: 'invalid' } }]);
	});

	it('treats a missing recurrence as none and counts the log without reading it', () => {
		const raw: Record<string, unknown> = clone();
		(raw.expenses as Record<string, unknown>[])[0].recurrenceRule = null;
		delete raw.activities;
		const { data } = parsed(raw);
		expect(data.expenses[0].recurrenceRule).toBe('NONE');
		expect(data.activities).toBe(0);
	});
});

describe('summarize', () => {
	it('gives the range of dates and how many repeat in Spliit', () => {
		expect(summarize(parsed().data)).toEqual({
			expenses: 13,
			firstDate: '2026-01-03',
			lastDate: '2026-01-14',
			recurring: 1
		});
	});

	it('has no dates for an export without expenses', () => {
		const raw = clone();
		raw.expenses = [];
		expect(summarize(parsed(raw).data)).toEqual({
			expenses: 0,
			firstDate: '',
			lastDate: '',
			recurring: 0
		});
	});
});

describe('expenseBody', () => {
	const groceries = () => parsed().data.expenses.find((e) => e.title === 'Groceries')!;

	it('maps people and category and marks the expense as coming from Spliit', () => {
		const { body, unknownParticipants } = expenseBody(groceries(), directory());
		expect(unknownParticipants).toBe(false);
		expect(body).toMatchObject({
			expenseDate: '2026-01-03',
			title: 'Groceries',
			category: 'cat-groceries',
			amount: 9500,
			paidBy: 'ours-Ada',
			splitMode: 'EVENLY',
			externalSource: 'spliit',
			externalId: groceries().id
		});
		expect(body.paidFor.map((p) => p.participant)).toEqual(['ours-Ada', 'ours-Bo', 'ours-Cy']);
	});

	it('leaves the category empty when there is no match, and writes weight 100 for every EVENLY row', () => {
		const odd = parsed().data.expenses.find((e) => e.title === 'Something odd')!;
		odd.paidFor = odd.paidFor.map((p) => ({ ...p, shares: 1 }));
		const { body } = expenseBody(odd, directory());
		expect(body.category).toBe('');
		expect(body.paidFor.every((p) => p.shares === 100)).toBe(true);
	});

	it('keeps the weights of the other modes', () => {
		const cabin = parsed().data.expenses.find((e) => e.title === 'Cabin')!;
		const { body } = expenseBody(cabin, directory());
		expect(body.paidFor.map((p) => p.shares)).toEqual([100, 200, 150, 50]);
	});

	it('does not carry recurrence over', () => {
		const streaming = parsed().data.expenses.find((e) => e.title === 'Streaming')!;
		expect(streaming.recurrenceRule).toBe('MONTHLY');
		expect(expenseBody(streaming, directory()).body).not.toHaveProperty('recurrence');
	});

	it('says when somebody is not in the export', () => {
		const row = groceries();
		row.paidById = 'ghost';
		expect(expenseBody(row, directory()).unknownParticipants).toBe(true);
		const other = groceries();
		other.paidFor = [{ participantId: 'ghost', shares: 100 }];
		expect(expenseBody(other, directory()).unknownParticipants).toBe(true);
	});

	it('looks categories up without regard to case or surrounding space', () => {
		expect(categoryLookupKey(' Food And Drink ', 'GROCERIES')).toBe(
			categoryLookupKey('Food and Drink', 'Groceries')
		);
	});
});

describe('spliitOwed', () => {
	const { data } = parsed();
	const people = new Map(data.participants.map((p) => [p.id, `ours-${p.name}`]));

	it('reproduces what Spliit computed for every expense of the export', () => {
		for (const row of data.expenses) {
			const owed = spliitOwed(row, people)!;
			const wanted = Object.fromEntries(
				Object.entries(expected.owed[row.id as keyof typeof expected.owed]).map(([id, amount]) => [
					people.get(id),
					amount
				])
			);
			expect(Object.fromEntries(owed), row.title).toEqual(wanted);
		}
	});

	it('differs from the engine on some of them, which is why it is used', () => {
		const differs = data.expenses.filter((row) => {
			const ours = computeOwed({
				seed: row.id,
				amount: row.amount,
				splitMode: row.splitMode as 'EVENLY',
				paidFor: row.paidFor.map((p) => ({ participant: p.participantId, shares: p.shares }))
			});
			const spliit = spliitOwed(row, new Map(data.participants.map((p) => [p.id, p.id])))!;
			return [...spliit].some(([id, amount]) => ours.get(id) !== amount);
		});
		expect(differs.length).toBeGreaterThan(0);
	});

	it('gives up on a split that does not cover the amount, so the engine can take over', () => {
		const row = { ...data.expenses[0], amount: 100, splitMode: 'BY_AMOUNT', paidFor: [] };
		expect(spliitOwed(row, people)).toBeNull();
		const unknown = { ...data.expenses[0], paidFor: [{ participantId: 'ghost', shares: 100 }] };
		expect(spliitOwed(unknown, people)).toBeNull();
	});
});
