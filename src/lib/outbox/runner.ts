import type { MirrorDb } from '../db/database.js';
import { withSyncLock, type LockApi } from '../db/locks.js';
import { listOps, patchOp } from '../db/outbox.js';
import { markUploaded, releaseDocuments } from '../db/pending-documents.js';
import type { ExpenseWrite, RemoteSource } from '../repo/remote.js';
import type { SyncSignals } from '../repo/sync-signals.js';
import { classifyAttemptError, type AttemptOutcome } from './errors.js';
import { getCurrencyFromGroup } from '../currency.js';
import { lookupRate } from '../rates/rate-cache.js';
import { withRate } from './rate-refresh.js';
import { retryDelay } from './retry.js';
import type { OutboxOp } from './types.js';
import { dbStamp } from '../groups/deleted-expenses.js';

export type RunResult =
	/** Everything that could be sent was. */
	| 'drained'
	/** Nothing was tried: the session needs a new sign-in. */
	| 'blocked'
	/** The server could not be reached or had a problem; a retry is scheduled. */
	| 'retry'
	/** The server refused the session; the queue waits for a new sign-in. */
	| 'paused'
	/** Another tab is already sending, or the database was closed. */
	| 'skipped'
	/** The server is known to be unreachable, so nothing was tried; the next reconnect sends. */
	| 'offline';

export type RunnerTimers = {
	set(callback: () => void, ms: number): unknown;
	clear(handle: unknown): void;
};

export type RunnerDeps = {
	db: MirrorDb;
	remote: RemoteSource;
	userId: string;
	signals: SyncSignals;
	locks?: LockApi;
	random?: () => number;
	timers?: RunnerTimers;
	/** A group's queue made progress: the caller pulls what the server added (activity, series). */
	onGroupSettled?: (groupId: string) => void;
	onRunning?: (running: boolean) => void;
};

const realTimers: RunnerTimers = {
	set: (callback, ms) => setTimeout(callback, ms),
	clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
};

type Step = 'sent' | 'held' | 'held-group' | 'stop-retry' | 'stop-auth';

/**
 * Sends the outbox to the server. One runner per user is active at a time across tabs (a Web
 * Lock), and it walks the queue in order:
 *
 * - a change that is sent replaces the mirror's copy with the server's (server owed amounts win)
 *   and leaves the queue in the same transaction, so readers never see both or neither;
 * - a change the server refused is parked as `failed` or `conflict` for the user; a conflict also
 *   holds the rest of its group's queue, other groups carry on;
 * - no answer, a 5xx or a rate limit stop the run and schedule a retry with growing, jittered
 *   delays, back to the shortest once a change gets through; a 401 stops it until the session is
 *   renewed.
 *
 * A change is marked `syncing` before it is sent and keeps its payload, so if the page dies
 * mid-request the next run sends the same thing again and the server's idempotent ids and replay
 * detection make that safe.
 */
export class OutboxRunner {
	private running: Promise<RunResult> | null = null;
	private again = false;
	private failures = 0;
	private timer: unknown = null;
	private readonly random: () => number;
	private readonly timers: RunnerTimers;

	constructor(private readonly deps: RunnerDeps) {
		this.random = deps.random ?? Math.random;
		this.timers = deps.timers ?? realTimers;
	}

	/** Sends what is waiting. Calls made while a run is going are folded into one more run after it. */
	kick(): Promise<RunResult> {
		this.cancelRetry();
		if (this.running) {
			this.again = true;
			return this.running.then((result) => this.afterRun(result));
		}
		this.running = this.run()
			.catch((err) => this.storageFailure(err))
			.finally(() => {
				this.running = null;
			});
		return this.running;
	}

	/** A kick that arrived during a run is not lost, whatever the run found to do. */
	private afterRun(result: RunResult): Promise<RunResult> | RunResult {
		if (this.again) {
			this.again = false;
			return this.kick();
		}
		return this.running ?? result;
	}

	dispose() {
		this.cancelRetry();
	}

	/** A closed database means the repo was torn down; any other storage error is retried. */
	private storageFailure(err: unknown): RunResult {
		if ((err as { name?: string }).name === 'DatabaseClosedError') return 'skipped';
		console.error('Outbox run failed', err);
		return this.scheduleRetry(new Set());
	}

	private async run(): Promise<RunResult> {
		const { signals, onRunning } = this.deps;
		if (!signals.canSync()) return 'blocked';
		if (signals.online && !signals.online()) return 'offline';

		onRunning?.(true);
		try {
			const lock = await withSyncLock(
				this.deps.userId,
				'outbox',
				() => this.pass(),
				this.deps.locks
			);
			return lock.ran ? lock.value : 'skipped';
		} finally {
			onRunning?.(false);
		}
	}

	/** One walk over the queue; repeats while new changes keep arriving behind it. */
	private async pass(): Promise<RunResult> {
		const touched = new Set<string>();
		for (;;) {
			const ops = await listOps(this.deps.db);
			const heldGroups = new Set<string>();
			const heldExpenses = new Set<string>();
			let sentAny = false;

			for (const op of ops) {
				if (op.status === 'failed' || op.status === 'conflict') {
					heldExpenses.add(op.expense);
					if (op.status === 'conflict') heldGroups.add(op.group);
					continue;
				}
				if (heldGroups.has(op.group) || heldExpenses.has(op.expense)) continue;
				if (await this.heldForRate(op)) {
					heldExpenses.add(op.expense);
					continue;
				}

				const step = await this.attempt(op);
				if (step === 'stop-retry') return this.scheduleRetry(touched);
				if (step === 'stop-auth') return 'paused';
				if (step === 'sent') {
					sentAny = true;
					touched.add(op.group);
				} else {
					heldExpenses.add(op.expense);
					if (step === 'held-group') heldGroups.add(op.group);
				}
			}
			if (!sentAny) break;
		}
		this.failures = 0;
		this.settle(touched);
		return 'drained';
	}

	private settle(groups: Set<string>) {
		for (const group of groups) this.deps.onGroupSettled?.(group);
	}

	private scheduleRetry(touched: Set<string>): RunResult {
		this.settle(touched);
		this.failures += 1;
		const delay = retryDelay(this.failures, this.random());
		this.timer = this.timers.set(() => {
			this.timer = null;
			void this.kick();
		}, delay);
		return 'retry';
	}

	private cancelRetry() {
		if (this.timer === null) return;
		this.timers.clear(this.timer);
		this.timer = null;
	}

	/**
	 * A foreign-currency change whose rate was saved earlier or typed waits for the person when the
	 * server now gives a rate that would change its amounts. Trouble reaching the server or no rate
	 * on offer never holds a change back.
	 */
	private async heldForRate(op: OutboxOp): Promise<boolean> {
		const { db, remote } = this.deps;
		if (op.rateOffer != null) return true;
		const { payload } = op;
		const unsettled = op.rateSource === 'cached' || op.rateSource === 'manual';
		if (op.type === 'delete' || op.status !== 'pending' || !payload || !unsettled) return false;
		if (op.rateReviewed || !payload.originalCurrency) return false;

		const group = await db.groups.get(op.group);
		if (!group?.currency_code) return false;
		let found;
		try {
			found = await lookupRate(
				db,
				remote,
				{ date: payload.expenseDate, base: payload.originalCurrency, quote: group.currency_code },
				{ now: Date.now, online: true }
			);
		} catch {
			return false;
		}
		if (found.status !== 'found' || found.source !== 'live') return false;

		const seq = op.seq as number;
		const refreshed = withRate(payload, found.entry.rate, getCurrencyFromGroup(group), op.expense);
		if (refreshed.kind === 'changed') {
			await patchOp(db, seq, { rateOffer: found.entry.rate });
			return true;
		}
		await patchOp(db, seq, { rateReviewed: true });
		return false;
	}

	private async attempt(op: OutboxOp): Promise<Step> {
		const { db, signals } = this.deps;
		const seq = op.seq as number;
		await patchOp(db, seq, { status: 'syncing', attempts: op.attempts + 1 });

		try {
			await this.send(op);
		} catch (err) {
			const outcome = classifyAttemptError(err, op.type, op);
			return this.settleFailure(op, outcome);
		}
		signals.reachable(true);
		this.failures = 0;
		return 'sent';
	}

	private async send(op: OutboxOp): Promise<void> {
		const { db, remote } = this.deps;
		const seq = op.seq as number;
		const baseRev = op.baseRev ?? (await db.expenses.get(op.expense))?.rev;

		if (op.type === 'delete') {
			await remote.deleteExpense(op.group, op.expense, baseRev);
			await this.finish(op, () => this.markDeleted(op));
			return;
		}
		if (op.type === 'restore') {
			const written = await remote.restoreExpense(op.group, op.expense);
			await this.finish(op, () => this.store(written));
			return;
		}
		await this.uploadPictures(op);
		if (op.type === 'create') {
			const written = await remote.createExpense(op.group, op.payload!, op.expense);
			await this.finish(op, () => this.store(written));
		} else {
			const written = await remote.updateExpense(op.group, op.expense, op.payload!, baseRev);
			await this.finish(op, () => this.store(written));
		}
	}

	/**
	 * Pictures picked while offline go up first, under the ids the change already lists. One that
	 * went up on an earlier attempt is not sent again.
	 */
	private async uploadPictures(op: OutboxOp): Promise<void> {
		const { db, remote } = this.deps;
		const rows = await db.pending_documents.bulkGet(op.payload?.documents ?? []);
		for (const row of rows) {
			if (!row || row.uploaded) continue;
			await remote.uploadDocument({
				id: row.id,
				group: op.group,
				file: row.blob,
				name: row.name,
				width: row.width,
				height: row.height
			});
			await markUploaded(db, row.id);
		}
	}

	/** The expense the server stored, with the documents it now has, replacing what was there. */
	private async store({ expense, documents }: ExpenseWrite): Promise<void> {
		const { db } = this.deps;
		await db.expenses.put(expense);
		await db.documents.where('expense').equals(expense.id).delete();
		await db.documents.bulkPut(documents);
	}

	/**
	 * A delete answers with no body, and the server keeps the expense until its purge date
	 * (bananasplit#177): the mirror marks it deleted, and the next pull brings the server's copy.
	 */
	private async markDeleted(op: OutboxOp): Promise<void> {
		const { db } = this.deps;
		const row = await db.expenses.get(op.expense);
		if (row && !row.deleted_at) {
			await db.expenses.put({ ...row, deleted_at: dbStamp(Date.now()), purge_at: '' });
		}
	}

	/** The server's answer into the mirror and the op out of the queue, in one transaction. */
	private finish(op: OutboxOp, write: () => PromiseLike<unknown>): Promise<void> {
		const { db } = this.deps;
		return db.transaction(
			'rw',
			[db.expenses, db.documents, db.outbox, db.pending_documents],
			async () => {
				await write();
				await db.outbox.delete(op.seq as number);
				await releaseDocuments(db, op.payload?.documents ?? []);
			}
		);
	}

	private async settleFailure(op: OutboxOp, outcome: AttemptOutcome): Promise<Step> {
		const { db, signals } = this.deps;
		const seq = op.seq as number;

		switch (outcome.kind) {
			case 'retry':
				signals.reachable(!outcome.unreachable);
				await patchOp(db, seq, { status: 'pending', lastError: outcome.message });
				return 'stop-retry';
			case 'auth':
				await patchOp(db, seq, { status: 'pending' });
				signals.authRejected();
				return 'stop-auth';
			case 'done':
				signals.reachable(true);
				await this.finish(op, async () => {
					if (op.type === 'delete') await this.markDeleted(op);
				});
				return 'sent';
			case 'failed':
				signals.reachable(true);
				await patchOp(db, seq, {
					status: 'failed',
					failure: outcome.failure,
					lastError: outcome.message,
					gone: outcome.gone
				});
				return 'held';
			case 'conflict':
				signals.reachable(true);
				await patchOp(db, seq, {
					status: 'conflict',
					conflict: outcome.conflict,
					lastError: outcome.message
				});
				return 'held-group';
		}
	}
}
