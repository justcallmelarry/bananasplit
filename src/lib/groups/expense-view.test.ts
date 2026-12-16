import { describe, expect, it } from 'vitest';
import type { ExpenseRow, PaidForRow } from '../db/types.js';
import { shareLines } from './expense-view.js';

const people = [
	{ id: 'a', name: 'Ada' },
	{ id: 'b', name: 'Bo' },
	{ id: 'c', name: 'Cy' }
];

const expense = (
	split_mode: ExpenseRow['split_mode'],
	paid_for: PaidForRow[]
): Pick<ExpenseRow, 'split_mode' | 'paid_for'> => ({ split_mode, paid_for });

describe('shareLines', () => {
	it('follows the display order and puts people who left last', () => {
		const lines = shareLines(
			expense('EVENLY', [
				{ participant: 'gone', shares: 1, amount: 100 },
				{ participant: 'c', shares: 1, amount: 100 },
				{ participant: 'a', shares: 1, amount: 100 }
			]),
			people
		);
		expect(lines).toEqual([
			{ participant: 'a', name: 'Ada', amount: 100, weight: null },
			{ participant: 'c', name: 'Cy', amount: 100, weight: null },
			{ participant: 'gone', name: null, amount: 100, weight: null }
		]);
	});

	it('gives the stored weights of shares and percentages', () => {
		const shares = shareLines(
			expense('BY_SHARES', [
				{ participant: 'a', shares: 150, amount: 600 },
				{ participant: 'b', shares: 100, amount: 400 }
			]),
			people
		);
		expect(shares.map((line) => line.weight)).toEqual([150, 100]);

		const percent = shareLines(
			expense('BY_PERCENTAGE', [
				{ participant: 'a', shares: 3333, amount: 333 },
				{ participant: 'b', shares: 6667, amount: 667 }
			]),
			people
		);
		expect(percent.map((line) => line.weight)).toEqual([3333, 6667]);
	});

	it('leaves the weight out when the amount is what was typed', () => {
		const lines = shareLines(
			expense('BY_AMOUNT', [{ participant: 'a', shares: 1000, amount: 1000 }]),
			people
		);
		expect(lines[0].weight).toBeNull();
	});
});
