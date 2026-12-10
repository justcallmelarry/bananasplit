import { describe, expect, it } from 'vitest';
import { getCurrency } from '../currency.js';
import { expenseRow } from '../repo/test-support.js';
import { conflictRows } from './conflict-view.js';

const lookup = {
	currency: getCurrency('EUR'),
	participants: new Map([
		['alice', 'Alice'],
		['bob', 'Bob']
	]),
	categories: new Map([['c1', 'Food']])
};

describe('conflictRows', () => {
	const mine = { ...expenseRow('e1', 'g1', 'alice', 3000, ['alice', 'bob']), title: 'Mine' };
	const theirs = {
		...expenseRow('e1', 'g1', 'bob', 4000, ['alice', 'bob']),
		title: 'Theirs',
		category: 'c1'
	};

	it('lists the changed fields first, with both versions as text', () => {
		const rows = conflictRows(mine, theirs, lookup);
		const changed = rows.filter((r) => r.changed).map((r) => r.field);
		expect(rows.slice(0, changed.length).map((r) => r.field)).toEqual(changed);
		expect(changed).toEqual(
			expect.arrayContaining(['title', 'amount', 'paid_by', 'category', 'paid_for'])
		);

		const by = Object.fromEntries(rows.map((r) => [r.field, r]));
		expect(by.title).toMatchObject({ mine: 'Mine', theirs: 'Theirs' });
		expect(by.paid_by).toMatchObject({ mine: 'Alice', theirs: 'Bob' });
		expect(by.category).toMatchObject({ mine: '', theirs: 'Food' });
		expect(by.amount.mine).toContain('30');
		expect(by.amount.theirs).toContain('40');
		expect(by.split_mode).toMatchObject({ mine: 'Evenly', changed: false });
	});

	it('flags nothing when both sides agree', () => {
		expect(conflictRows(mine, mine, lookup).some((r) => r.changed)).toBe(false);
	});
});
