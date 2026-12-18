import { describe, expect, it } from 'vitest';
import { planEnqueue } from './plan.js';
import type { ExpenseRow } from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import type { NewOp, OutboxOp } from './types.js';

const values = (title: string) => ({ title }) as unknown as ExpenseFormValues;

let counter = 0;
function incoming(type: NewOp['type'], title: string, baseRev: number | null = null): NewOp {
	counter += 1;
	return {
		opId: `op${counter}`,
		type,
		group: 'g',
		expense: 'e',
		payload: type === 'delete' || type === 'restore' ? null : values(title),
		baseRev,
		title,
		createdAt: counter
	};
}

function queued(type: OutboxOp['type'], title: string, extra: Partial<OutboxOp> = {}): OutboxOp {
	return {
		...incoming(type, title, type === 'create' ? null : 3),
		seq: 7,
		attempts: 0,
		lastError: '',
		status: 'pending',
		failure: null,
		conflict: null,
		...extra
	};
}

describe('planEnqueue', () => {
	it('appends to an empty queue', () => {
		const plan = planEnqueue(undefined, incoming('create', 'a'));
		expect(plan.kind).toBe('append');
	});

	it('merges create + update into one create with the final values', () => {
		const create = queued('create', 'a');
		const plan = planEnqueue(create, incoming('update', 'b', 1));
		expect(plan).toMatchObject({
			kind: 'replace',
			seq: 7,
			op: { type: 'create', baseRev: null, opId: create.opId, payload: values('b') }
		});
	});

	it('drops create + delete', () => {
		expect(planEnqueue(queued('create', 'a'), incoming('delete', 'a', 1))).toEqual({
			kind: 'drop',
			seq: 7
		});
	});

	it('keeps the original base revision across update + update', () => {
		const plan = planEnqueue(queued('update', 'a', { baseRev: 3 }), incoming('update', 'b', 4));
		expect(plan).toMatchObject({ kind: 'replace', op: { type: 'update', baseRev: 3 } });
	});

	it('turns update + delete into a delete on the original base revision', () => {
		const plan = planEnqueue(queued('update', 'a', { baseRev: 3 }), incoming('delete', 'a', 4));
		expect(plan).toMatchObject({
			kind: 'replace',
			op: { type: 'delete', baseRev: 3, payload: null }
		});
	});

	it('ignores anything after a queued delete', () => {
		expect(planEnqueue(queued('delete', 'a'), incoming('update', 'b', 1)).kind).toBe('ignore');
		expect(planEnqueue(queued('delete', 'a'), incoming('delete', 'a', 1)).kind).toBe('ignore');
	});

	it('never merges into an op that is being sent', () => {
		for (const type of ['create', 'update'] as const) {
			const plan = planEnqueue(queued(type, 'a', { status: 'syncing' }), incoming('update', 'b'));
			expect(plan.kind).toBe('append');
		}
		expect(
			planEnqueue(queued('create', 'a', { status: 'syncing' }), incoming('delete', 'a')).kind
		).toBe('append');
	});

	it('returns a failed op to pending, with its error cleared, when it is edited', () => {
		const failed = queued('create', 'a', {
			status: 'failed',
			failure: 'invalid',
			lastError: 'Category does not exist',
			attempts: 2
		});
		const plan = planEnqueue(failed, incoming('update', 'b'));
		expect(plan).toMatchObject({
			kind: 'replace',
			op: { status: 'pending', failure: null, lastError: '', attempts: 0 }
		});
	});

	it("takes the server's revision as the base when a conflicted update is edited", () => {
		const conflicted = queued('update', 'a', {
			baseRev: 3,
			status: 'conflict',
			conflict: { kind: 'stale', theirs: { rev: 5 } as ExpenseRow }
		});
		expect(planEnqueue(conflicted, incoming('update', 'b'))).toMatchObject({
			op: { baseRev: 5, status: 'pending', conflict: null }
		});
	});

	it('keeps a conflict a conflict when the expense is then deleted', () => {
		const conflict = { kind: 'stale', theirs: { rev: 5 } as ExpenseRow } as const;
		const conflicted = queued('update', 'a', { baseRev: 3, status: 'conflict', conflict });
		expect(planEnqueue(conflicted, incoming('delete', 'a'))).toMatchObject({
			op: { type: 'delete', baseRev: 3, status: 'conflict', conflict }
		});
	});

	it('cancels a queued delete with a restore, and a queued restore with a delete', () => {
		expect(planEnqueue(queued('delete', 'a'), incoming('restore', 'a'))).toEqual({
			kind: 'drop',
			seq: 7
		});
		expect(planEnqueue(queued('restore', 'a'), incoming('delete', 'a'))).toEqual({
			kind: 'drop',
			seq: 7
		});
	});

	it('queues a restore behind a delete that is being sent', () => {
		const sending = queued('delete', 'a', { status: 'syncing' });
		expect(planEnqueue(sending, incoming('restore', 'a'))).toMatchObject({
			kind: 'append',
			op: { type: 'restore' }
		});
	});

	it('sends an edit after a restore on the revision the restore leaves', () => {
		for (const status of ['pending', 'syncing'] as const) {
			const restore = queued('restore', 'a', { status });
			expect(planEnqueue(restore, incoming('update', 'b', 3))).toMatchObject({
				kind: 'append',
				op: { type: 'update', baseRev: null, payload: values('b') }
			});
		}
	});

	it('ignores a restore of an expense whose last change leaves it live', () => {
		expect(planEnqueue(queued('update', 'a'), incoming('restore', 'a'))).toEqual({
			kind: 'ignore'
		});
		expect(planEnqueue(queued('restore', 'a'), incoming('restore', 'a'))).toEqual({
			kind: 'ignore'
		});
	});
});
