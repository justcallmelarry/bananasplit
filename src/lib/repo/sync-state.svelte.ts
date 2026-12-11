import { withSyncLock, type LockApi } from '../db/locks.js';
import type { StorageHealth } from '../db/storage-health.svelte.js';
import type { SyncSignals } from './sync-signals.js';
import { isAuthRejected, isNetworkError } from '../pb-errors.js';

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error';
export type SyncOutcome = 'synced' | 'offline' | 'skipped' | 'error';

export type SyncContext = {
	userId: string;
	health: StorageHealth;
	locks?: LockApi;
	now: () => number;
	signals: SyncSignals;
};

/** Progress of one revalidation (the overview or a group), shared by every store. */
export class SyncState {
	status = $state<SyncStatus>('idle');
	lastSyncedAt = $state<number | null>(null);
	error = $state<unknown>(null);
	private running: Promise<SyncOutcome> | null = null;
	private queued: (() => Promise<void>) | null = null;

	constructor(
		private readonly context: SyncContext,
		private readonly scope: string
	) {}

	/**
	 * Runs one revalidation at a time per store and one per user across tabs. A request that
	 * arrives while one is running waits for it and then runs once more, so a write made in the
	 * meantime is always covered. Network failures leave the mirror as it is and report
	 * `offline`; a quota error is surfaced through `StorageHealth`.
	 */
	run(task: () => Promise<void>): Promise<SyncOutcome> {
		if (this.running) {
			this.queued = task;
			return this.running;
		}
		this.running = this.drain(task).finally(() => {
			this.running = null;
		});
		return this.running;
	}

	private async drain(task: () => Promise<void>): Promise<SyncOutcome> {
		let outcome = await this.execute(task);
		while (this.queued) {
			const next = this.queued;
			this.queued = null;
			outcome = await this.execute(next);
		}
		return outcome;
	}

	private async execute(task: () => Promise<void>): Promise<SyncOutcome> {
		const { userId, health, locks, now, signals } = this.context;
		if (!signals.canSync()) {
			this.status = 'offline';
			return 'offline';
		}
		this.status = 'syncing';
		try {
			const result = await withSyncLock(userId, this.scope, task, locks);
			if (!result.ran) {
				this.status = 'idle';
				return 'skipped';
			}
			signals.reachable(true);
			health.noteWriteOk();
			this.status = 'idle';
			this.error = null;
			this.lastSyncedAt = now();
			return 'synced';
		} catch (err) {
			this.error = err;
			if (isNetworkError(err)) {
				signals.reachable(false);
				this.status = 'offline';
				return 'offline';
			}
			if (isAuthRejected(err)) {
				signals.authRejected();
				this.status = 'offline';
				return 'offline';
			}
			health.noteWriteError(err);
			this.status = 'error';
			return 'error';
		}
	}
}
