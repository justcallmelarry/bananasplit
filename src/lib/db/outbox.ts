import type { MirrorDb } from './database.js';
import { releaseDocuments } from './pending-documents.js';
import { getCurrencyFromGroup } from '../currency.js';
import { planEnqueue } from '../outbox/plan.js';
import { withRate } from '../outbox/rate-refresh.js';
import type { EnqueuePlan, NewOp, OutboxOp } from '../outbox/types.js';

/**
 * Queues a change in the outbox, collapsing it into the expense's last queued change where that is
 * safe (`planEnqueue`). One transaction, so two tabs cannot interleave their reads and writes.
 */
export function enqueueOp(db: MirrorDb, incoming: NewOp): Promise<EnqueuePlan['kind']> {
	return db.transaction('rw', [db.outbox, db.pending_documents], async () => {
		const ops = await db.outbox.where('expense').equals(incoming.expense).toArray();
		const last = ops.sort((a, b) => (a.seq as number) - (b.seq as number)).at(-1);
		const plan = planEnqueue(last, incoming);
		if (plan.kind === 'append') await db.outbox.add(plan.op);
		else if (plan.kind === 'replace') await db.outbox.put(plan.op);
		else if (plan.kind === 'drop') await db.outbox.delete(plan.seq);
		if (plan.kind === 'replace' || plan.kind === 'drop') {
			await releaseDocuments(db, last?.payload?.documents ?? []);
		}
		return plan.kind;
	});
}

/** Every queued change, in the order they must reach the server. */
export function listOps(db: MirrorDb): Promise<OutboxOp[]> {
	return db.outbox.orderBy('seq').toArray();
}

export function patchOp(db: MirrorDb, seq: number, patch: Partial<OutboxOp>): Promise<number> {
	return db.outbox.update(seq, patch);
}

/** Drops a change, and the pictures that were only waiting for it. */
export function removeOp(db: MirrorDb, seq: number): Promise<void> {
	return db.transaction('rw', [db.outbox, db.pending_documents], async () => {
		const op = await db.outbox.get(seq);
		await db.outbox.delete(seq);
		await releaseDocuments(db, op?.payload?.documents ?? []);
	});
}

/** A failed change, edited or not, goes back in line. */
export function retryOp(db: MirrorDb, seq: number): Promise<number> {
	return db.outbox.update(seq, {
		status: 'pending',
		failure: null,
		lastError: '',
		attempts: 0
	});
}

export type ConflictResolution =
	/** Resend my change against the server's current revision. */
	| { kind: 'keep-mine' }
	/** Drop my change and show the server's expense. */
	| { kind: 'take-theirs' }
	/** My edit of an expense somebody deleted, made again as a new expense. */
	| { kind: 'restore-as-new'; newId: string }
	/**
	 * My edit of an expense somebody soft-deleted (bananasplit#177): the expense is restored, then
	 * my edit is sent on top. `newOpId` names the edit, which queues behind the restore.
	 */
	| { kind: 'restore-and-keep-mine'; newOpId: string };

/**
 * Settles a conflicted change. All of it happens in one transaction, so the screen never shows
 * the change half resolved.
 */
export function resolveConflict(
	db: MirrorDb,
	seq: number,
	resolution: ConflictResolution
): Promise<void> {
	return db.transaction(
		'rw',
		[db.outbox, db.expenses, db.documents, db.pending_documents],
		async () => {
			const op = await db.outbox.get(seq);
			if (!op || op.status !== 'conflict' || !op.conflict) return;
			const { conflict } = op;

			if (resolution.kind === 'take-theirs') {
				if (conflict.theirs) {
					await db.expenses.put(conflict.theirs);
					if (conflict.theirsDocuments) {
						await db.documents.where('expense').equals(op.expense).delete();
						await db.documents.bulkPut(conflict.theirsDocuments);
					}
				} else {
					await db.expenses.delete(op.expense);
					await db.documents.where('expense').equals(op.expense).delete();
				}
				await db.outbox.delete(seq);
				await releaseDocuments(db, op.payload?.documents ?? []);
			} else if (resolution.kind === 'keep-mine' && conflict.kind === 'stale') {
				await db.outbox.update(seq, {
					baseRev: conflict.theirs.rev,
					status: 'pending',
					conflict: null,
					lastError: '',
					attempts: 0
				});
			} else if (
				resolution.kind === 'restore-and-keep-mine' &&
				conflict.kind === 'deleted' &&
				conflict.theirs &&
				op.type === 'update'
			) {
				await db.expenses.put(conflict.theirs);
				const reset = { status: 'pending', conflict: null, lastError: '', attempts: 0 } as const;
				await db.outbox.update(seq, { ...reset, type: 'restore', payload: null, baseRev: null });
				await db.outbox.add({
					...op,
					...reset,
					seq: undefined,
					opId: resolution.newOpId,
					baseRev: null,
					failure: null
				});
			} else if (
				resolution.kind === 'restore-as-new' &&
				conflict.kind === 'deleted' &&
				op.type === 'update'
			) {
				await db.expenses.delete(op.expense);
				await db.outbox.update(seq, {
					type: 'create',
					expense: resolution.newId,
					baseRev: null,
					status: 'pending',
					conflict: null,
					lastError: '',
					attempts: 0
				});
			}
		}
	);
}

/**
 * Answers the offer of a fresher rate on a waiting change: `use` rewrites the change with it
 * (`withRate`, which never touches anything the server has), `keep` leaves the change as it is.
 * Either way the change is no longer held and the rate is not offered again.
 */
export function answerRateOffer(db: MirrorDb, seq: number, answer: 'use' | 'keep'): Promise<void> {
	return db.transaction('rw', [db.outbox, db.groups], async () => {
		const op = await db.outbox.get(seq);
		if (!op || op.rateOffer == null) return;
		const done = { rateOffer: null, rateReviewed: true } satisfies Partial<OutboxOp>;
		const group = await db.groups.get(op.group);
		if (answer === 'use' && op.payload && group) {
			const result = withRate(op.payload, op.rateOffer, getCurrencyFromGroup(group), op.expense);
			if (result.kind === 'changed') {
				await db.outbox.update(seq, { ...done, payload: result.values, rateSource: 'live' });
				return;
			}
		}
		await db.outbox.update(seq, done);
	});
}
