import type { DocumentRow, ExpenseRow } from '../db/types.js';
import type { RateSource } from '../rates/rate-cache.js';
import type { ExpenseFormValues } from '../schemas.js';

/** `restore` takes back a soft-deleted expense (bananasplit#177). */
export type OpType = 'create' | 'update' | 'delete' | 'restore';

/**
 * `pending` waits for its turn, `syncing` has been sent (or may have been: a crash leaves it
 * here and the retry is safe because ids and payloads are idempotent), `failed` needs the user
 * (the server refused it), `conflict` lost a race with someone else's change.
 */
export type OpStatus = 'pending' | 'syncing' | 'failed' | 'conflict';

/**
 * Why a failed op failed: `invalid` can be fixed in the form, `access` can only be discarded (as
 * can a restore that came too late).
 */
export type OpFailure = 'invalid' | 'access';

export type OpConflict =
	/**
	 * The expense changed on the server since `baseRev`; `theirs` is its current state and
	 * `theirsDocuments` the documents it has there (absent on a conflict stored before they were kept).
	 */
	| { kind: 'stale'; theirs: ExpenseRow; theirsDocuments?: DocumentRow[] }
	/**
	 * The expense was deleted on the server. `theirs` is the soft-deleted expense while it can
	 * still be restored (bananasplit#177), absent once it is gone for good.
	 */
	| { kind: 'deleted'; theirs?: ExpenseRow; theirsDocuments?: DocumentRow[] };

export type OutboxOp = {
	/** Assigned by IndexedDB on insert; the order of the queue. */
	seq?: number;
	opId: string;
	type: OpType;
	group: string;
	expense: string;
	/** The form's output; null for a delete or a restore. */
	payload: ExpenseFormValues | null;
	/**
	 * The revision the change is based on: the server's `rev` of the expense when it was edited.
	 * Null for a create, and for a change queued behind one that is still being sent, whose
	 * revision is read from the mirror when its turn comes.
	 */
	baseRev: number | null;
	/** For labels: the expense's title when the change was made. */
	title: string;
	/**
	 * Where the exchange rate of a foreign-currency expense came from, so a rate that was typed or
	 * saved earlier can be told from one the server gave. Absent on changes queued before it existed.
	 */
	rateSource?: RateSource | null;
	/**
	 * A fresher rate the server gave once the device was back online, waiting for the person to
	 * take it or keep their own. The change is held while this is set.
	 */
	rateOffer?: number | null;
	/** The rate was looked at, and taken or kept; it is not offered again. */
	rateReviewed?: boolean;
	/**
	 * The names of the participants the payload refers to when it was queued, so a change the server
	 * refuses because someone was removed can still say who.
	 */
	participantNames?: Record<string, string>;
	/** Participants the server said no longer exist in the group; set when the change failed on them. */
	gone?: string[];
	createdAt: number;
	attempts: number;
	lastError: string;
	status: OpStatus;
	failure: OpFailure | null;
	conflict: OpConflict | null;
};

export type NewOp = Pick<
	OutboxOp,
	'type' | 'group' | 'expense' | 'payload' | 'baseRev' | 'title' | 'rateSource' | 'participantNames'
> & {
	opId: string;
	createdAt: number;
};

/** What to do with the queue for one expense when a change arrives. */
export type EnqueuePlan =
	| { kind: 'append'; op: OutboxOp }
	| { kind: 'replace'; seq: number; op: OutboxOp }
	| { kind: 'drop'; seq: number }
	| { kind: 'ignore' };
