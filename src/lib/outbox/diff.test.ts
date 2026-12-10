import { describe, expect, it } from 'vitest';
import { expenseRow } from '../repo/test-support.js';
import { diffExpenses } from './diff.js';

describe('diffExpenses', () => {
	const base = expenseRow('e1', 'g1', 'alice', 3000, ['alice', 'bob']);

	it('flags nothing for equal expenses, however the split rows are ordered', () => {
		const same = { ...base, paid_for: [...base.paid_for].reverse() };
		expect(diffExpenses(base, same).filter((d) => d.changed)).toEqual([]);
	});

	it('flags the fields that differ and only those', () => {
		const theirs = { ...base, title: 'Lunch', amount: 4000, notes: 'n' };
		expect(
			diffExpenses(base, theirs)
				.filter((d) => d.changed)
				.map((d) => d.field)
		).toEqual(['title', 'amount', 'notes']);
	});

	it('flags a changed split', () => {
		const theirs = expenseRow('e1', 'g1', 'alice', 3000, ['alice']);
		expect(diffExpenses(base, theirs).find((d) => d.field === 'paid_for')?.changed).toBe(true);
	});
});
