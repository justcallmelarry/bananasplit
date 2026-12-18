import { describe, expect, it } from 'vitest';
import type { ExpenseRow } from '../db/types.js';
import {
	canRestoreExpense,
	compareDeleted,
	isDeletedExpense,
	partitionExpenses,
	plannedPurgeDay,
	purgeDay
} from './deleted-expenses.js';

const row = (id: string, deleted_at?: string, purge_at?: string) =>
	({ id, deleted_at, purge_at }) as ExpenseRow;

const DAY = 24 * 60 * 60 * 1000;

describe('deleted expenses', () => {
	it('treats a row without the field, or with it empty, as live', () => {
		expect(isDeletedExpense(row('a'))).toBe(false);
		expect(isDeletedExpense(row('a', ''))).toBe(false);
		expect(isDeletedExpense(row('a', '2026-04-02 10:00:00.000Z'))).toBe(true);
	});

	it('splits a list into live and deleted rows, keeping their order', () => {
		const rows = [row('a'), row('b', 'x'), row('c', ''), row('d', 'y')];
		const { live, deleted } = partitionExpenses(rows);
		expect(live.map((r) => r.id)).toEqual(['a', 'c']);
		expect(deleted.map((r) => r.id)).toEqual(['b', 'd']);
	});

	it('orders the most recently deleted first', () => {
		const rows = [
			row('a', '2026-04-01 00:00:00.000Z'),
			row('b', '2026-04-03 00:00:00.000Z'),
			row('c', '2026-04-02 00:00:00.000Z')
		];
		expect(rows.sort(compareDeleted).map((r) => r.id)).toEqual(['b', 'c', 'a']);
	});

	it("takes the server's purge date, or estimates one for a deletion still on the device", () => {
		expect(purgeDay(row('a', '2026-04-02 10:00:00.000Z', '2026-05-09 10:00:00.000Z'), 30)).toBe(
			'2026-05-09'
		);
		expect(purgeDay(row('a', '2026-04-02 10:00:00.000Z', ''), 30)).toBe('2026-05-02');
		expect(purgeDay(row('a'), 30)).toBe('');
		expect(plannedPurgeDay(7, Date.UTC(2026, 11, 30, 12))).toBe('2027-01-06');
	});

	it('can be restored only until the purge date', () => {
		const deleted = row('a', '2026-04-02 10:00:00.000Z', '2026-05-02 10:00:00.000Z');
		const purge = Date.parse('2026-05-02T10:00:00.000Z');
		expect(canRestoreExpense(deleted, 30, purge - DAY)).toBe(true);
		expect(canRestoreExpense(deleted, 30, purge)).toBe(false);
		expect(canRestoreExpense(row('a'), 30, 0)).toBe(false);
	});
});
