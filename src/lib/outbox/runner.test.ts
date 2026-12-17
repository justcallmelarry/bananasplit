import 'fake-indexeddb/auto';
import { ClientResponseError } from 'pocketbase';
import { afterEach, describe, expect, it } from 'vitest';
import { MirrorDb } from '../db/database.js';
import { answerRateOffer, enqueueOp, listOps, patchOp, resolveConflict } from '../db/outbox.js';
import type { ExpenseRow, PendingDocumentRow } from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import { RemoteConflictError, RemoteUploadError } from '../repo/remote.js';
import type { SyncSignals } from '../repo/sync-signals.js';
import {
	expenseRow,
	FakeRemote,
	formValues,
	group,
	networkError,
	participant
} from '../repo/test-support.js';
import { OutboxRunner, type RunnerTimers } from './runner.js';
import type { NewOp } from './types.js';

const dbs: MirrorDb[] = [];
let n = 0;
afterEach(async () => {
	for (const db of dbs.splice(0)) await db.delete();
});

function manualTimers() {
	const pending = new Map<number, { callback: () => void; ms: number }>();
	let id = 0;
	const timers: RunnerTimers = {
		set(callback, ms) {
			const mine = ++id;
			pending.set(mine, {
				callback: () => {
					pending.delete(mine);
					callback();
				},
				ms
			});
			return mine;
		},
		clear: (handle) => void pending.delete(handle as number)
	};
	return { timers, pending };
}

function setup(
	options: {
		canSync?: () => boolean;
		online?: () => boolean;
		locks?: Parameters<typeof withLocks>[0];
	} = {}
) {
	const db = new MirrorDb(`runner-${n++}`);
	dbs.push(db);
	const remote = new FakeRemote();
	remote.groups.set('g2', {
		group: group('g2'),
		participants: [participant('alice', 'g2', 'u1'), participant('bob', 'g2')],
		expenses: [],
		series: [],
		activities: [],
		documents: []
	});
	const clock = manualTimers();
	const seen = { reachable: [] as boolean[], rejected: 0, settled: [] as string[] };
	const signals: SyncSignals = {
		canSync: options.canSync ?? (() => true),
		online: options.online,
		reachable: (ok) => seen.reachable.push(ok),
		authRejected: () => seen.rejected++
	};
	const runner = new OutboxRunner({
		db,
		remote,
		userId: 'u1',
		signals,
		timers: clock.timers,
		random: () => 0,
		onGroupSettled: (g) => seen.settled.push(g),
		locks: options.locks ? withLocks(options.locks) : undefined
	});
	return { db, remote, runner, clock, seen };
}

function withLocks(held: Set<string>) {
	return {
		request: async (name: string, _o: unknown, cb: (l: object | null) => unknown) =>
			held.has(name) ? cb(null) : cb({})
	} as never;
}

let ids = 0;
const op = (
	type: NewOp['type'],
	expense: string,
	extra: Partial<NewOp> & { values?: ExpenseFormValues } = {},
	groupId = 'g1'
): NewOp => {
	ids += 1;
	const { values, ...rest } = extra;
	return {
		opId: `op${ids}`,
		type,
		group: groupId,
		expense,
		payload:
			type === 'delete' || type === 'restore'
				? null
				: (values ?? formValues(`T ${expense}`, 'alice', 1000, ['alice', 'bob'])),
		baseRev: type === 'create' ? null : 1,
		title: expense,
		createdAt: ids,
		...rest
	};
};

const mirrorIds = async (db: MirrorDb) => (await db.expenses.toArray()).map((e) => e.id).sort();

describe('OutboxRunner', () => {
	it('sends changes in order, puts the server rows in the mirror and empties the queue', async () => {
		const { db, remote, runner, seen } = setup();
		await db.expenses.put(remote.groups.get('g1')!.expenses[0]);
		await enqueueOp(db, op('create', 'n1'));
		await enqueueOp(
			db,
			op('update', 'e1', { values: formValues('Edited', 'alice', 3000, ['alice']) })
		);
		await enqueueOp(db, op('create', 'n2'));

		expect(await runner.kick()).toBe('drained');

		expect(remote.calls.filter((c) => /Expense/.test(c))).toEqual([
			'createExpense:n1',
			'updateExpense:e1',
			'createExpense:n2'
		]);
		expect(await listOps(db)).toEqual([]);
		expect(await mirrorIds(db)).toEqual(['e1', 'n1', 'n2']);
		expect((await db.expenses.get('e1'))?.title).toBe('Edited');
		expect((await db.expenses.get('e1'))?.rev).toBe(2);
		expect(seen.settled).toEqual(['g1']);
		expect(seen.reachable.at(-1)).toBe(true);
	});

	it('keeps the change and retries later, with backoff, when the server cannot be reached', async () => {
		const { db, remote, runner, clock, seen } = setup();
		await enqueueOp(db, op('create', 'n1'));
		await enqueueOp(db, op('create', 'n2'));
		remote.online = false;

		expect(await runner.kick()).toBe('retry');
		const [first, second] = await listOps(db);
		expect(first).toMatchObject({ status: 'pending', attempts: 1, lastError: expect.any(String) });
		expect(second).toMatchObject({ status: 'pending', attempts: 0 });
		expect(seen.reachable.at(-1)).toBe(false);
		expect([...clock.pending.values()].map((t) => t.ms)).toEqual([1000]);

		remote.online = true;
		[...clock.pending.values()][0].callback();
		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect(await mirrorIds(db)).toEqual(['n1', 'n2']);
		expect([...clock.pending.values()]).toEqual([]);
	});

	it('grows the retry delay while the failures continue', async () => {
		const { db, remote, runner, clock } = setup();
		await enqueueOp(db, op('create', 'n1'));
		remote.online = false;
		const delays: number[] = [];
		for (let i = 0; i < 4; i++) {
			await runner.kick();
			delays.push([...clock.pending.values()].at(-1)!.ms);
		}
		expect(delays).toEqual([1000, 2000, 4000, 8000]);
	});

	it('starts the retry delay over once a change gets through', async () => {
		const { db, remote, runner, clock } = setup();
		await enqueueOp(db, op('create', 'n1'));
		await enqueueOp(db, op('create', 'n2'));
		remote.failures.set('createExpense:n1', [networkError(), networkError()]);
		remote.failures.set('createExpense:n2', [networkError()]);
		await runner.kick();
		await runner.kick();
		expect([...clock.pending.values()].at(-1)!.ms).toBe(2000);
		expect(await runner.kick()).toBe('retry');
		expect(await mirrorIds(db)).toEqual(['n1']);
		expect([...clock.pending.values()].at(-1)!.ms).toBe(1000);
	});

	it('retries a server error without giving up the change', async () => {
		const { db, remote, runner, clock } = setup();
		await enqueueOp(db, op('create', 'n1'));
		remote.failures.set('createExpense', [new ClientResponseError({ status: 503, response: {} })]);
		expect(await runner.kick()).toBe('retry');
		expect(clock.pending.size).toBe(1);
		expect(await runner.kick()).toBe('drained');
		expect(await mirrorIds(db)).toEqual(['n1']);
	});

	it('pauses on a 401 and tells the session flow', async () => {
		const { db, remote, runner, seen } = setup();
		await enqueueOp(db, op('create', 'n1'));
		remote.failures.set('createExpense', [new ClientResponseError({ status: 401, response: {} })]);
		expect(await runner.kick()).toBe('paused');
		expect(seen.rejected).toBe(1);
		expect((await listOps(db))[0].status).toBe('pending');
	});

	it('does nothing while the session cannot sync', async () => {
		const { db, remote, runner } = setup({ canSync: () => false });
		await enqueueOp(db, op('create', 'n1'));
		expect(await runner.kick()).toBe('blocked');
		expect(remote.calls).toEqual([]);
		expect(await listOps(db)).toHaveLength(1);
	});

	it('parks a refused change as failed and carries on with the others', async () => {
		const { db, remote, runner } = setup();
		await enqueueOp(db, op('create', 'bad'));
		await enqueueOp(db, op('create', 'good'));
		remote.failures.set('createExpense:bad', [
			new ClientResponseError({
				status: 400,
				response: { data: { category: { code: 'invalid', message: 'x' } } }
			})
		]);
		expect(await runner.kick()).toBe('drained');

		const [bad] = await listOps(db);
		expect(bad).toMatchObject({ expense: 'bad', status: 'failed', failure: 'invalid' });
		expect(bad.lastError).toContain('category: invalid');
		expect(await mirrorIds(db)).toEqual(['good']);
	});

	it('parks a change naming someone who was removed, with who it was', async () => {
		const { db, remote, runner } = setup();
		await enqueueOp(
			db,
			op('create', 'e1', {
				values: formValues('Dinner', 'alice', 1000, ['alice', 'bob']),
				participantNames: { alice: 'Alice', bob: 'Bob' }
			})
		);
		remote.failures.set('createExpense:e1', [
			new ClientResponseError({
				status: 400,
				response: { data: { 'paidFor.1.participant': { code: 'invalid', message: 'x' } } }
			})
		]);
		await runner.kick();

		const [parked] = await listOps(db);
		expect(parked).toMatchObject({ status: 'failed', failure: 'invalid', gone: ['bob'] });
		expect(parked.lastError).toContain('Bob is no longer in this group');
	});

	it('does not send anything queued behind a failed change to the same expense', async () => {
		const { db, remote, runner } = setup();
		await enqueueOp(db, op('create', 'a'));
		const [created] = await listOps(db);
		await patchOp(db, created.seq as number, { status: 'syncing' });
		await enqueueOp(db, op('update', 'a'));
		remote.failures.set('createExpense:a', [
			new ClientResponseError({ status: 403, response: {} })
		]);

		await runner.kick();
		expect((await listOps(db)).map((o) => [o.type, o.status])).toEqual([
			['create', 'failed'],
			['update', 'pending']
		]);
		expect(remote.calls.some((c) => c.startsWith('updateExpense'))).toBe(false);
	});

	it('stops the group queue on a conflict but keeps sending other groups', async () => {
		const { db, remote, runner } = setup();
		await db.expenses.put(remote.groups.get('g1')!.expenses[0]);
		const theirs: ExpenseRow = { ...remote.groups.get('g1')!.expenses[0], title: 'Theirs', rev: 4 };
		remote.groups.get('g1')!.expenses[0] = theirs;

		await enqueueOp(db, op('update', 'e1', { baseRev: 1 }));
		await enqueueOp(db, op('create', 'later-in-g1'));
		await enqueueOp(db, op('create', 'in-g2'));
		const ops = await listOps(db);
		await patchOp(db, ops[2].seq as number, {});
		await db.outbox.update(ops[2].seq as number, { group: 'g2' });

		await runner.kick();

		const left = await listOps(db);
		expect(left.map((o) => [o.expense, o.status])).toEqual([
			['e1', 'conflict'],
			['later-in-g1', 'pending']
		]);
		expect(left[0].conflict).toMatchObject({ kind: 'stale', theirs: { rev: 4, title: 'Theirs' } });
		expect(remote.groups.get('g2')!.expenses.map((e) => e.id)).toEqual(['in-g2']);
		expect(remote.calls).not.toContain('createExpense:later-in-g1');
	});

	it('reports an edit of an expense somebody deleted as a conflict', async () => {
		const { db, remote, runner } = setup();
		await db.expenses.put(remote.groups.get('g1')!.expenses[0]);
		remote.groups.get('g1')!.expenses = [];
		remote.deletedIds.add('e1');
		await enqueueOp(db, op('update', 'e1', { baseRev: 1 }));
		await runner.kick();
		expect((await listOps(db))[0]).toMatchObject({
			status: 'conflict',
			conflict: { kind: 'deleted' }
		});
	});

	it('finishes a delete of an expense that is already gone', async () => {
		const { db, remote, runner } = setup();
		await db.expenses.put(remote.groups.get('g1')!.expenses[0]);
		remote.groups.get('g1')!.expenses = [];
		remote.deletedIds.add('e1');
		await enqueueOp(db, op('delete', 'e1', { baseRev: 1 }));
		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect((await db.expenses.get('e1'))?.deleted_at).not.toBe('');
	});

	it('keeps a deleted expense in the mirror, marked deleted, until the server purges it', async () => {
		const { db, remote, runner } = setup();
		await db.expenses.put(remote.groups.get('g1')!.expenses[0]);
		await enqueueOp(db, op('delete', 'e1', { baseRev: 1 }));
		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect(remote.groups.get('g1')!.expenses[0]).toMatchObject({ id: 'e1', rev: 2 });
		expect(remote.groups.get('g1')!.expenses[0].deleted_at).not.toBe('');
		expect((await db.expenses.get('e1'))?.deleted_at).not.toBe('');
	});

	it('restores a deleted expense and sends an edit queued behind it on the new revision', async () => {
		const { db, remote, runner } = setup();
		const server = remote.groups.get('g1')!;
		server.expenses[0] = { ...server.expenses[0], deleted_at: 'x', purge_at: '2099-01-01', rev: 2 };
		await db.expenses.put(server.expenses[0]);
		await enqueueOp(db, op('restore', 'e1', { baseRev: null }));
		await enqueueOp(
			db,
			op('update', 'e1', { baseRev: 2, values: formValues('Back', 'alice', 3000, ['alice']) })
		);

		expect(await runner.kick()).toBe('drained');
		expect(remote.calls.filter((c) => /Expense/.test(c))).toEqual([
			'restoreExpense:e1',
			'updateExpense:e1'
		]);
		expect(server.expenses[0]).toMatchObject({ title: 'Back', deleted_at: '', rev: 4 });
		expect(await db.expenses.get('e1')).toMatchObject({ title: 'Back', deleted_at: '' });
	});

	it('parks a restore that came too late as failed, to be discarded', async () => {
		const { db, remote, runner } = setup();
		await db.expenses.put(remote.groups.get('g1')!.expenses[0]);
		remote.purge('g1', 'e1');
		await enqueueOp(db, op('restore', 'e1', { baseRev: null }));
		await runner.kick();
		expect((await listOps(db))[0]).toMatchObject({ status: 'failed', failure: 'access' });
	});

	it('restores an expense somebody deleted with my edit on top when asked to', async () => {
		const { db, remote, runner } = setup();
		const server = remote.groups.get('g1')!;
		await db.expenses.put(server.expenses[0]);
		server.expenses[0] = { ...server.expenses[0], deleted_at: 'x', purge_at: '2099-01-01', rev: 2 };
		await enqueueOp(
			db,
			op('update', 'e1', { baseRev: 1, values: formValues('Mine', 'alice', 3000, ['alice']) })
		);
		await runner.kick();
		const [conflicted] = await listOps(db);
		expect(conflicted.conflict).toMatchObject({ kind: 'deleted', theirs: { id: 'e1', rev: 2 } });

		await resolveConflict(db, conflicted.seq as number, {
			kind: 'restore-and-keep-mine',
			newOpId: 'again'
		});
		expect((await listOps(db)).map((o) => [o.type, o.status])).toEqual([
			['restore', 'pending'],
			['update', 'pending']
		]);
		expect(await runner.kick()).toBe('drained');
		expect(server.expenses[0]).toMatchObject({ title: 'Mine', deleted_at: '', rev: 4 });
		expect(await listOps(db)).toEqual([]);
	});

	it('reads the revision from the mirror for a change queued behind a send', async () => {
		const { db, remote, runner } = setup();
		await enqueueOp(db, op('create', 'a'));
		const [created] = await listOps(db);
		await patchOp(db, created.seq as number, { status: 'syncing' });
		await enqueueOp(db, op('update', 'a', { baseRev: null }));

		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect((await db.expenses.get('a'))?.rev).toBe(2);
		expect(remote.groups.get('g1')!.expenses.find((e) => e.id === 'a')?.rev).toBe(2);
	});

	it('resumes a send that was cut off without creating the expense twice', async () => {
		const { db, remote, runner } = setup();
		await enqueueOp(db, op('create', 'a'));
		const [created] = await listOps(db);

		// the request reached the server, then the page died before the answer was handled
		await patchOp(db, created.seq as number, { status: 'syncing', attempts: 1 });
		await remote.createExpense('g1', created.payload!, 'a');

		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect(remote.groups.get('g1')!.expenses.filter((e) => e.id === 'a')).toHaveLength(1);
		expect(await mirrorIds(db)).toEqual(['a']);
		expect(remote.creates('a')).toBe(2);
	});

	it('sends what is queued while a run is going in the same call', async () => {
		const { db, runner } = setup();
		await enqueueOp(db, op('create', 'first'));
		const running = runner.kick();
		await enqueueOp(db, op('create', 'second'));
		const again = runner.kick();
		await Promise.all([running, again]);
		expect(await listOps(db)).toEqual([]);
		expect(await mirrorIds(db)).toEqual(['first', 'second']);
	});

	it('does not lose a kick that arrives just as a run gives up for being offline', async () => {
		let online = false;
		const { db, runner } = setup({ online: () => online });
		await enqueueOp(db, op('create', 'a'));

		const first = runner.kick();
		online = true;
		const second = runner.kick();
		expect(await first).toBe('offline');
		await second;

		expect(await listOps(db)).toEqual([]);
		expect(await mirrorIds(db)).toEqual(['a']);
	});

	it('leaves the queue to another tab that is already sending', async () => {
		const { db, remote, runner } = setup({ locks: new Set(['bananasplit:sync:u1:outbox']) });
		await enqueueOp(db, op('create', 'a'));
		expect(await runner.kick()).toBe('skipped');
		expect(remote.calls).toEqual([]);
		expect(await listOps(db)).toHaveLength(1);
	});

	it('treats a network error thrown as a plain TypeError like any other', async () => {
		const { db, remote, runner } = setup();
		await enqueueOp(db, op('create', 'a'));
		remote.failures.set('createExpense', [networkError()]);
		expect(await runner.kick()).toBe('retry');
	});
});

const picture = (id: string, uploaded = false): PendingDocumentRow => ({
	id,
	group: 'g1',
	name: `${id}.jpg`,
	type: 'image/jpeg',
	size: 3,
	width: 10,
	height: 20,
	blob: new Blob(['abc'], { type: 'image/jpeg' }),
	created: 1,
	uploaded
});

const withPictures = (...documents: string[]) =>
	({ ...formValues('Receipt', 'alice', 1000, ['alice', 'bob']), documents }) as ExpenseFormValues;

describe('OutboxRunner and pictures waiting on the device', () => {
	it('uploads each picture under its own id before it sends the expense, then drops the copies', async () => {
		const { db, remote, runner } = setup();
		await db.pending_documents.bulkPut([picture('docaaaaaaaaaaaa'), picture('docbbbbbbbbbbbb')]);
		await enqueueOp(
			db,
			op('create', 'n1', { values: withPictures('docaaaaaaaaaaaa', 'docbbbbbbbbbbbb') })
		);

		expect(await runner.kick()).toBe('drained');

		expect(remote.calls.filter((c) => /Expense|Document/.test(c))).toEqual([
			'uploadDocument:docaaaaaaaaaaaa',
			'uploadDocument:docbbbbbbbbbbbb',
			'createExpense:n1'
		]);
		expect(remote.uploads.get('docaaaaaaaaaaaa')).toMatchObject({
			group: 'g1',
			name: 'docaaaaaaaaaaaa.jpg',
			width: 10,
			height: 20
		});
		expect(await db.pending_documents.count()).toBe(0);
		expect(await listOps(db)).toEqual([]);
	});

	it('does not send a picture again when only the expense needs another attempt', async () => {
		const { db, remote, runner } = setup();
		await db.pending_documents.put(picture('docaaaaaaaaaaaa'));
		await enqueueOp(db, op('create', 'n1', { values: withPictures('docaaaaaaaaaaaa') }));
		remote.failures.set('createExpense', [networkError()]);

		expect(await runner.kick()).toBe('retry');
		expect((await db.pending_documents.get('docaaaaaaaaaaaa'))?.uploaded).toBe(true);

		await runner.kick();
		expect(remote.calls.filter((c) => c.startsWith('uploadDocument'))).toHaveLength(1);
		expect(await db.pending_documents.count()).toBe(0);
	});

	it('keeps the expense and the picture, and retries, while the upload cannot get through', async () => {
		const { db, remote, runner } = setup();
		await db.pending_documents.put(picture('docaaaaaaaaaaaa'));
		await enqueueOp(db, op('create', 'n1', { values: withPictures('docaaaaaaaaaaaa') }));
		remote.failures.set('uploadDocument', [networkError()]);

		expect(await runner.kick()).toBe('retry');
		expect(remote.calls).not.toContain('createExpense:n1');
		expect((await listOps(db))[0]).toMatchObject({ status: 'pending' });

		expect(await runner.kick()).toBe('drained');
		expect(remote.uploads.has('docaaaaaaaaaaaa')).toBe(true);
		expect(remote.calls).toContain('createExpense:n1');
	});

	it.each([
		['groupLimit', /limit of documents/],
		['disabled', /turned off/],
		['tooLarge', /too large/]
	] as const)(
		'fails the expense with a precise message when the server refuses (%s)',
		async (problem, message) => {
			const { db, remote, runner } = setup();
			await db.pending_documents.put(picture('docaaaaaaaaaaaa'));
			await enqueueOp(db, op('create', 'n1', { values: withPictures('docaaaaaaaaaaaa') }));
			remote.failures.set('uploadDocument', [new RemoteUploadError(problem)]);

			await runner.kick();

			const [failed] = await listOps(db);
			expect(failed).toMatchObject({ status: 'failed', failure: 'invalid' });
			expect(failed.lastError).toMatch(message);
			expect(remote.calls).not.toContain('createExpense:n1');
			expect(await db.pending_documents.count()).toBe(1);
		}
	);

	it('leaves the pictures of a second change that still lists them, until that is sent too', async () => {
		const { db, remote, runner } = setup();
		await db.pending_documents.put(picture('docaaaaaaaaaaaa'));
		await enqueueOp(db, op('create', 'n1', { values: withPictures('docaaaaaaaaaaaa') }));
		await patchOp(db, (await listOps(db))[0].seq as number, { status: 'syncing' });
		await enqueueOp(
			db,
			op('update', 'n1', { values: withPictures('docaaaaaaaaaaaa'), baseRev: null })
		);

		await runner.kick();

		expect(remote.calls.filter((c) => c.startsWith('uploadDocument'))).toHaveLength(1);
		expect(await db.pending_documents.count()).toBe(0);
		expect(await listOps(db)).toEqual([]);
	});
});

it('keeps RemoteConflictError and the fake in step', async () => {
	const remote = new FakeRemote();
	await expect(
		remote.updateExpense('g1', 'e1', formValues('x', 'alice', 1, ['alice']), 99)
	).rejects.toBeInstanceOf(RemoteConflictError);
	expect(expenseRow('x', 'g1', 'alice', 1, ['alice']).rev).toBe(1);
});

describe('a fresher rate for a change that waits', () => {
	const foreign = (): ExpenseFormValues =>
		({
			...formValues('Ferry', 'alice', 10500, ['alice', 'bob']),
			originalAmount: 10000,
			originalCurrency: 'CHF',
			conversionRate: 1.05
		}) as ExpenseFormValues;

	async function queued(rateSource: 'cached' | 'manual' | 'live' = 'manual') {
		const kit = setup();
		await kit.db.groups.put(group('g1'));
		kit.remote.rates.set('2026-04-01|CHF|USD', [
			{ date: '2026-04-01', base: 'CHF', quote: 'USD', rate: 1.1 }
		]);
		await enqueueOp(kit.db, op('create', 'f1', { values: foreign(), rateSource }));
		return kit;
	}

	it('holds the change, offering the rate, while the rest of the queue goes on', async () => {
		const { db, remote, runner } = await queued();
		await enqueueOp(db, op('create', 'n1'));

		expect(await runner.kick()).toBe('drained');

		expect(remote.calls.filter((c) => /createExpense/.test(c))).toEqual(['createExpense:n1']);
		const [held] = await listOps(db);
		expect(held).toMatchObject({ expense: 'f1', status: 'pending', rateOffer: 1.1 });
	});

	it('does not ask again once the change is held', async () => {
		const { db, remote, runner } = await queued();
		await runner.kick();
		await runner.kick();
		expect(remote.calls.filter((c) => c.startsWith('loadRate'))).toHaveLength(1);
		expect((await listOps(db))[0].rateOffer).toBe(1.1);
	});

	it('sends the change with the new rate and amounts once it is taken', async () => {
		const { db, remote, runner } = await queued('cached');
		await runner.kick();
		const [held] = await listOps(db);
		await answerRateOffer(db, held.seq as number, 'use');
		expect((await listOps(db))[0]).toMatchObject({
			rateOffer: null,
			rateReviewed: true,
			rateSource: 'live',
			payload: { amount: 11000, originalAmount: 10000, conversionRate: 1.1 }
		});

		await runner.kick();

		expect(await listOps(db)).toEqual([]);
		expect(remote.calls).toContain('createExpense:f1');
		expect((await db.expenses.get('f1'))?.amount).toBe(11000);
	});

	it('sends the change as it was when the rate is kept, and does not offer it again', async () => {
		const { db, remote, runner } = await queued();
		await runner.kick();
		const [held] = await listOps(db);
		await answerRateOffer(db, held.seq as number, 'keep');

		await runner.kick();

		expect(await listOps(db)).toEqual([]);
		expect((await db.expenses.get('f1'))?.amount).toBe(10500);
		expect(remote.calls.filter((c) => c.startsWith('loadRate'))).toHaveLength(1);
	});

	it('sends at once when the fresh rate changes nothing', async () => {
		const { db, remote, runner } = await queued();
		remote.rates.set('2026-04-01|CHF|USD', [
			{ date: '2026-04-01', base: 'CHF', quote: 'USD', rate: 1.05004 }
		]);
		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect(remote.calls).toContain('createExpense:f1');
	});

	it('sends at once when the server has no rate or cannot be asked', async () => {
		const none = await queued();
		none.remote.rates.clear();
		await none.runner.kick();
		expect(await listOps(none.db)).toEqual([]);

		const failing = await queued();
		failing.remote.failures.set('loadRate', [networkError()]);
		await failing.runner.kick();
		expect(await listOps(failing.db)).toEqual([]);
	});

	it('leaves a change alone whose rate the server gave', async () => {
		const { db, remote, runner } = await queued('live');
		await runner.kick();
		expect(await listOps(db)).toEqual([]);
		expect(remote.calls.some((c) => c.startsWith('loadRate'))).toBe(false);
	});
});
