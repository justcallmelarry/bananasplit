import { describe, expect, it } from 'vitest';
import type { DocumentRow, ExpenseRow } from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import { computeOwed } from '../splits/index.js';
import { buildExpenseRow, overlayDocuments, overlayExpenses } from './optimistic.js';
import type { OutboxOp } from './types.js';

const values = (overrides: Partial<ExpenseFormValues> = {}): ExpenseFormValues =>
	({
		expenseDate: '2026-12-01',
		title: 'Dinner',
		category: 'c1',
		amount: 1000,
		originalAmount: undefined,
		originalCurrency: '',
		conversionRate: undefined,
		paidBy: 'alice',
		paidFor: [
			{ participant: 'alice', shares: 100 },
			{ participant: 'bob', shares: 100 },
			{ participant: 'carol', shares: 100 }
		],
		splitMode: 'EVENLY',
		saveDefaultSplittingOptions: false,
		isReimbursement: false,
		documents: [],
		notes: '',
		recurrenceRule: 'NONE',
		...overrides
	}) as ExpenseFormValues;

const stored = (id: string, title = 'Stored'): ExpenseRow =>
	buildExpenseRow({
		id,
		group: 'g1',
		values: values({ title }),
		userId: 'u1',
		at: 0,
		base: undefined
	});

function op(partial: Partial<OutboxOp> & Pick<OutboxOp, 'type' | 'expense' | 'seq'>): OutboxOp {
	return {
		opId: `o${partial.seq}`,
		group: 'g1',
		payload: partial.type === 'delete' ? null : values(),
		baseRev: null,
		title: 't',
		createdAt: 1_000,
		attempts: 0,
		lastError: '',
		status: 'pending',
		failure: null,
		conflict: null,
		...partial
	};
}

describe('buildExpenseRow', () => {
	it('stores the owed amounts the split engine gives for the same id', () => {
		const row = buildExpenseRow({
			id: 'abc123abc123abc',
			group: 'g1',
			values: values(),
			userId: 'u1',
			at: 0
		});
		const owed = computeOwed({
			seed: 'abc123abc123abc',
			amount: 1000,
			splitMode: 'EVENLY',
			paidFor: values().paidFor
		});
		expect(row.paid_for.map((p) => [p.participant, p.amount])).toEqual([...owed.entries()]);
		expect(row.paid_for.reduce((sum, p) => sum + p.amount, 0)).toBe(1000);
		expect(row).toMatchObject({ rev: 0, created_by: 'u1', series: '', original_amount: 0 });
	});

	it('keeps what only the server knows when editing', () => {
		const base = { ...stored('e1'), rev: 4, series: 's1', external_id: 'x', created_by: 'bob' };
		const row = buildExpenseRow({
			id: 'e1',
			group: 'g1',
			values: values({ title: 'Edited' }),
			userId: 'u1',
			at: 5_000,
			base
		});
		expect(row).toMatchObject({
			title: 'Edited',
			rev: 4,
			series: 's1',
			external_id: 'x',
			created_by: 'bob',
			created: base.created
		});
		expect(row.updated).not.toBe(base.updated);
	});
});

describe('overlayExpenses', () => {
	it('marks who the server said is gone, with the names kept at queue time', () => {
		const { pending } = overlayExpenses(
			[],
			[
				op({
					seq: 1,
					type: 'create',
					expense: 'n',
					status: 'failed',
					failure: 'invalid',
					gone: ['p2', 'p3'],
					participantNames: { p2: 'Pat' }
				})
			],
			'u1'
		);
		expect(pending.get('n')?.gone).toEqual([
			{ id: 'p2', name: 'Pat' },
			{ id: 'p3', name: '' }
		]);
		expect(
			overlayExpenses([], [op({ seq: 2, type: 'create', expense: 'm' })], 'u1').pending.get('m')
				?.gone
		).toEqual([]);
	});

	it('shows a queued create, with its owed amounts, and marks it', () => {
		const { expenses, pending } = overlayExpenses(
			[stored('e1')],
			[op({ seq: 1, type: 'create', expense: 'new1' })],
			'u1'
		);
		expect(expenses.map((e) => e.id).sort()).toEqual(['e1', 'new1']);
		expect(pending.get('new1')).toMatchObject({ type: 'create', status: 'pending' });
		expect(pending.has('e1')).toBe(false);
	});

	it('shows queued edits over the stored row and marks deleted expenses', () => {
		const { expenses } = overlayExpenses(
			[stored('e1'), stored('e2')],
			[
				op({ seq: 1, type: 'update', expense: 'e1', payload: values({ title: 'Edited' }) }),
				op({ seq: 2, type: 'delete', expense: 'e2', createdAt: Date.UTC(2026, 3, 2) })
			],
			'u1'
		);
		expect(expenses.map((e) => [e.id, e.title, e.deleted_at])).toEqual([
			['e1', 'Edited', ''],
			['e2', stored('e2').title, '2026-04-02 00:00:00.000Z']
		]);
		expect(expenses[1].purge_at).toBe('');
	});

	it('shows a queued restore as live again, and a delete of an unknown expense as nothing', () => {
		const { expenses, pending } = overlayExpenses(
			[
				{
					...stored('e1'),
					deleted_at: '2026-04-02 10:00:00.000Z',
					purge_at: '2026-05-02 10:00:00.000Z'
				}
			],
			[
				op({ seq: 1, type: 'restore', expense: 'e1' }),
				op({ seq: 2, type: 'delete', expense: 'x' })
			],
			'u1'
		);
		expect(expenses.map((e) => [e.id, e.deleted_at, e.purge_at])).toEqual([['e1', '', '']]);
		expect(pending.get('e1')?.type).toBe('restore');
	});

	it('keeps showing an edit whose expense is no longer in the mirror', () => {
		const { expenses, pending } = overlayExpenses(
			[],
			[op({ seq: 1, type: 'update', expense: 'gone', payload: values({ title: 'Kept' }) })],
			'u1'
		);
		expect(expenses.map((e) => [e.id, e.title])).toEqual([['gone', 'Kept']]);
		expect(pending.get('gone')?.type).toBe('update');
	});

	it('applies the ops in queue order', () => {
		const { expenses, pending } = overlayExpenses(
			[],
			[
				op({ seq: 2, type: 'update', expense: 'n', payload: values({ title: 'second' }) }),
				op({ seq: 1, type: 'create', expense: 'n', payload: values({ title: 'first' }) })
			],
			'u1'
		);
		expect(expenses.map((e) => e.title)).toEqual(['second']);
		expect(pending.get('n')?.type).toBe('update');
	});

	it('leaves the mirror rows alone', () => {
		const rows = [stored('e1')];
		overlayExpenses(rows, [op({ seq: 1, type: 'delete', expense: 'e1' })], 'u1');
		expect(rows).toHaveLength(1);
	});
});

describe('overlayDocuments', () => {
	const doc = (id: string, expense: string, file = `${id}.jpg`): DocumentRow => ({
		id,
		group: 'g1',
		expense,
		file,
		width: 10,
		height: 10,
		created: '',
		updated: ''
	});
	const mirrored = [doc('d1', 'e1'), doc('d2', 'e1'), doc('d3', 'e2')];

	it('is the mirror when nothing is waiting', () => {
		expect(overlayDocuments(mirrored, [])).toEqual(mirrored);
	});

	it('lists what a waiting create or edit attaches', () => {
		const edit = op({
			type: 'update',
			expense: 'e1',
			seq: 1,
			payload: values({ documents: ['d2'] })
		});
		expect(overlayDocuments(mirrored, [edit]).map((d) => [d.id, d.expense])).toEqual([
			['d2', 'e1'],
			['d3', 'e2']
		]);
	});

	it('keeps a document the mirror has not seen, without a file, so an edit does not drop it', () => {
		const create = op({
			type: 'create',
			expense: 'e9',
			seq: 1,
			payload: values({ documents: ['new1'] })
		});
		const row = overlayDocuments(mirrored, [create]).find((d) => d.id === 'new1');
		expect(row).toMatchObject({ expense: 'e9', group: 'g1', file: '' });
	});

	it('keeps the documents of an expense waiting to be deleted, which can be restored', () => {
		const remove = op({ type: 'delete', expense: 'e1', seq: 1 });
		expect(overlayDocuments(mirrored, [remove]).map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
	});

	it('applies waiting changes in the order they were made', () => {
		const first = op({
			type: 'update',
			expense: 'e1',
			seq: 1,
			payload: values({ documents: ['d1'] })
		});
		const second = op({
			type: 'update',
			expense: 'e1',
			seq: 2,
			payload: values({ documents: [] })
		});
		expect(overlayDocuments(mirrored, [second, first]).filter((d) => d.expense === 'e1')).toEqual(
			[]
		);
	});
});
