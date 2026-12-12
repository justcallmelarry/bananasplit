import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExpenseFormValues } from '../schemas.js';
import type { NewOp } from '../outbox/types.js';
import { MirrorDb } from './database.js';
import type { DocumentRow, ExpenseRow } from './types.js';
import { enqueueOp, listOps, patchOp, removeOp, resolveConflict, retryOp } from './outbox.js';

const dbs: MirrorDb[] = [];
let n = 0;
const open = () => {
	const db = new MirrorDb(`outbox-${n++}`);
	dbs.push(db);
	return db;
};
afterEach(async () => {
	for (const db of dbs.splice(0)) {
		await db.delete();
	}
});

let ids = 0;
export function op(
	type: NewOp['type'],
	expense: string,
	title: string,
	baseRev: number | null = null,
	group = 'g1'
): NewOp {
	ids += 1;
	return {
		opId: `o${ids}`,
		type,
		group,
		expense,
		payload: type === 'delete' ? null : ({ title } as unknown as ExpenseFormValues),
		baseRev,
		title,
		createdAt: ids
	};
}

describe('outbox table', () => {
	it('keeps changes in the order they were made', async () => {
		const db = open();
		await enqueueOp(db, op('create', 'a', 'A'));
		await enqueueOp(db, op('create', 'b', 'B'));
		await enqueueOp(db, op('update', 'c', 'C', 2));
		expect((await listOps(db)).map((o) => o.expense)).toEqual(['a', 'b', 'c']);
	});

	it('collapses a change into the same expense in place, keeping its position', async () => {
		const db = open();
		await enqueueOp(db, op('create', 'a', 'A'));
		await enqueueOp(db, op('create', 'b', 'B'));
		expect(await enqueueOp(db, op('update', 'a', 'A2', 1))).toBe('replace');
		const ops = await listOps(db);
		expect(ops.map((o) => [o.expense, o.type, o.title])).toEqual([
			['a', 'create', 'A2'],
			['b', 'create', 'B']
		]);
	});

	it('drops a create that is deleted again', async () => {
		const db = open();
		await enqueueOp(db, op('create', 'a', 'A'));
		expect(await enqueueOp(db, op('delete', 'a', 'A', 1))).toBe('drop');
		expect(await listOps(db)).toEqual([]);
	});

	it('queues behind a change that is being sent', async () => {
		const db = open();
		await enqueueOp(db, op('create', 'a', 'A'));
		const [first] = await listOps(db);
		await patchOp(db, first.seq as number, { status: 'syncing' });
		await enqueueOp(db, op('update', 'a', 'A2'));
		const ops = await listOps(db);
		expect(ops.map((o) => [o.type, o.status])).toEqual([
			['create', 'syncing'],
			['update', 'pending']
		]);
		await removeOp(db, first.seq as number);
		expect((await listOps(db)).map((o) => o.type)).toEqual(['update']);
	});
});

describe('resolving', () => {
	const theirs = {
		id: 'e1',
		group: 'g1',
		rev: 5,
		title: 'Theirs',
		paid_for: []
	} as unknown as ExpenseRow;

	async function conflicted(
		db: MirrorDb,
		type: 'update' | 'delete',
		conflict: NonNullable<Awaited<ReturnType<typeof listOps>>[number]['conflict']>
	) {
		await enqueueOp(db, op(type, 'e1', 'Mine', 3));
		const [queued] = await listOps(db);
		await patchOp(db, queued.seq as number, { status: 'conflict', conflict });
		return queued.seq as number;
	}

	it('retries a failed change from the start', async () => {
		const db = open();
		await enqueueOp(db, op('create', 'a', 'A'));
		const [queued] = await listOps(db);
		await patchOp(db, queued.seq as number, {
			status: 'failed',
			failure: 'invalid',
			lastError: 'no',
			attempts: 3
		});
		await retryOp(db, queued.seq as number);
		expect((await listOps(db))[0]).toMatchObject({
			status: 'pending',
			failure: null,
			lastError: '',
			attempts: 0
		});
	});

	it("keeps mine by basing the change on the server's revision", async () => {
		const db = open();
		const seq = await conflicted(db, 'update', { kind: 'stale', theirs });
		await resolveConflict(db, seq, { kind: 'keep-mine' });
		expect((await listOps(db))[0]).toMatchObject({ baseRev: 5, status: 'pending', conflict: null });
	});

	it("takes theirs by showing the server's expense and dropping the change", async () => {
		const db = open();
		const seq = await conflicted(db, 'update', { kind: 'stale', theirs });
		await resolveConflict(db, seq, { kind: 'take-theirs' });
		expect(await listOps(db)).toEqual([]);
		expect((await db.expenses.get('e1'))?.title).toBe('Theirs');
	});

	it("takes theirs with the server's documents, replacing the expense's rows as a set", async () => {
		const db = open();
		const row = (id: string, expense: string) =>
			({ id, group: 'g1', expense, file: `${id}.png` }) as unknown as DocumentRow;
		await db.documents.bulkPut([row('old1', 'e1'), row('old2', 'e1'), row('other', 'e2')]);
		const seq = await conflicted(db, 'update', {
			kind: 'stale',
			theirs,
			theirsDocuments: [row('new1', 'e1'), row('old2', 'e1')]
		});
		await resolveConflict(db, seq, { kind: 'take-theirs' });
		expect(
			(await db.documents.where('expense').equals('e1').toArray()).map((d) => d.id).sort()
		).toEqual(['new1', 'old2']);
		expect(await db.documents.get('other')).toBeDefined();
	});

	it('leaves the documents alone when the conflict did not keep any', async () => {
		const db = open();
		await db.documents.put({ id: 'd1', group: 'g1', expense: 'e1', file: 'd1.png' } as DocumentRow);
		const seq = await conflicted(db, 'update', { kind: 'stale', theirs });
		await resolveConflict(db, seq, { kind: 'take-theirs' });
		expect(await db.documents.get('d1')).toBeDefined();
	});

	it('takes theirs for a deleted expense by removing it locally', async () => {
		const db = open();
		await db.expenses.put({ ...theirs, rev: 3 });
		const seq = await conflicted(db, 'update', { kind: 'deleted' });
		await resolveConflict(db, seq, { kind: 'take-theirs' });
		expect(await db.expenses.get('e1')).toBeUndefined();
		expect(await listOps(db)).toEqual([]);
	});

	it('restores an edit of a deleted expense as a new expense', async () => {
		const db = open();
		await db.expenses.put({ ...theirs, rev: 3 });
		const seq = await conflicted(db, 'update', { kind: 'deleted' });
		await resolveConflict(db, seq, { kind: 'restore-as-new', newId: 'fresh0000000001' });
		expect(await db.expenses.get('e1')).toBeUndefined();
		expect((await listOps(db))[0]).toMatchObject({
			type: 'create',
			expense: 'fresh0000000001',
			baseRev: null,
			status: 'pending',
			conflict: null
		});
	});

	it('ignores a resolution that does not fit the conflict', async () => {
		const db = open();
		const seq = await conflicted(db, 'update', { kind: 'deleted' });
		await resolveConflict(db, seq, { kind: 'keep-mine' });
		expect((await listOps(db))[0].status).toBe('conflict');
	});
});
