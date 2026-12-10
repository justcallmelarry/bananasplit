import type { MirrorDb } from '../db/database.js';
import type { LockApi } from '../db/locks.js';
import type { StorageHealth } from '../db/storage-health.svelte.js';
import type { RemoteSource } from './remote.js';
import type { SyncSignals } from './sync-signals.js';

/** What every store of one signed-in user shares. */
export type StoreContext = {
	db: MirrorDb;
	remote: RemoteSource;
	userId: string;
	health: StorageHealth;
	locks?: LockApi;
	now: () => number;
	signals: SyncSignals;
	/** Asks the outbox to send what is waiting. */
	kickOutbox: () => void;
	/** Called after the overview was written to the mirror: the mirror is now usable offline. */
	onOverviewSynced: () => Promise<void>;
};
