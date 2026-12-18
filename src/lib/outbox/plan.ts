import type { EnqueuePlan, NewOp, OutboxOp } from './types.js';

function fresh(incoming: NewOp): OutboxOp {
	return {
		...incoming,
		attempts: 0,
		lastError: '',
		status: 'pending',
		failure: null,
		conflict: null
	};
}

/**
 * How a change joins the queue, given the last queued change for the same expense (`last`, if
 * any). Sequences for one expense collapse where that cannot change the outcome:
 *
 * - create + update: one create with the final values;
 * - create + delete: nothing at all, the server never hears of it;
 * - update + update: one update with the last values, still based on the first one's revision;
 * - update + delete: one delete, based on the first one's revision;
 * - delete + restore, restore + delete: nothing at all (bananasplit#177);
 * - restore + update: both, the edit sent after the restore on the revision the restore leaves
 *   (read from the mirror when its turn comes), since restoring bumps the revision.
 *
 * An op being sent (`syncing`) is never touched: it may already have reached the server, and a
 * replay only stays safe while its payload is unchanged. A change after it simply queues behind.
 * Editing an op that failed or conflicted is the user's answer to it, so it goes back to pending;
 * an edit over a stale conflict also takes the server's revision as its base, because the user
 * has now seen their change against it.
 */
export function planEnqueue(last: OutboxOp | undefined, incoming: NewOp): EnqueuePlan {
	if (last?.type === 'restore' && incoming.type === 'update') {
		return { kind: 'append', op: fresh({ ...incoming, baseRev: null }) };
	}
	if (!last || last.status === 'syncing') return { kind: 'append', op: fresh(incoming) };
	const seq = last.seq as number;

	if (last.type === 'delete') {
		return incoming.type === 'restore' ? { kind: 'drop', seq } : { kind: 'ignore' };
	}
	if (last.type === 'restore') {
		return incoming.type === 'delete' ? { kind: 'drop', seq } : { kind: 'ignore' };
	}
	// Only a deleted expense is restored, and the last change here leaves it live.
	if (incoming.type === 'restore') return { kind: 'ignore' };

	if (last.type === 'create') {
		if (incoming.type === 'delete') return { kind: 'drop', seq };
		return {
			kind: 'replace',
			seq,
			op: {
				...fresh({ ...incoming, type: 'create', baseRev: null }),
				seq,
				opId: last.opId,
				createdAt: last.createdAt
			}
		};
	}

	const adoptsTheirs = incoming.type === 'update' && last.conflict?.kind === 'stale';
	const baseRev = adoptsTheirs
		? (last.conflict as { theirs: { rev: number } }).theirs.rev
		: last.baseRev;
	const merged: OutboxOp = {
		...fresh({ ...incoming, baseRev }),
		seq,
		opId: last.opId,
		createdAt: last.createdAt
	};
	if (incoming.type === 'delete' && last.status === 'conflict') {
		return { kind: 'replace', seq, op: { ...merged, status: 'conflict', conflict: last.conflict } };
	}
	return { kind: 'replace', seq, op: merged };
}
