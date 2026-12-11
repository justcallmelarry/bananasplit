export type StorageApi = Pick<StorageManager, 'persist' | 'persisted' | 'estimate'>;

/** Warn when this share of the quota (in tenths) is used. */
const NEAR_QUOTA_TENTHS = 8;

export function isQuotaError(err: unknown): boolean {
	for (let e: unknown = err, depth = 0; e && depth < 4; depth++) {
		if ((e as { name?: unknown }).name === 'QuotaExceededError') return true;
		e = (e as { inner?: unknown }).inner;
	}
	return false;
}

/** What the device lets us keep: persistence, space, and whether a write ever ran out of it. */
export class StorageHealth {
	/** null until asked, or when the browser has no storage API. */
	persisted = $state<boolean | null>(null);
	usage = $state<number | null>(null);
	quota = $state<number | null>(null);
	quotaExceeded = $state(false);
	/** The last change could not be written to the outbox, so it exists only on screen. */
	changesNotSaved = $state(false);

	constructor(
		private readonly storage: StorageApi | undefined = typeof navigator === 'undefined'
			? undefined
			: navigator.storage
	) {}

	get nearQuota(): boolean {
		return (
			this.quotaExceeded ||
			(this.usage !== null &&
				this.quota !== null &&
				this.quota > 0 &&
				this.usage * 10 >= this.quota * NEAR_QUOTA_TENTHS)
		);
	}

	/**
	 * What the user should be told about storage, worst first: a change that was not saved, a write
	 * that ran out of room, or room that is nearly gone.
	 */
	get warning(): 'unsaved' | 'full' | 'near' | null {
		if (this.changesNotSaved) return 'unsaved';
		if (this.quotaExceeded) return 'full';
		return this.nearQuota ? 'near' : null;
	}

	/** Asks the browser not to evict the mirror; call after the first successful sync. */
	async requestPersistence(): Promise<void> {
		const storage = this.storage;
		if (!storage?.persist) return;
		try {
			this.persisted = (await storage.persisted?.()) ?? false;
			if (!this.persisted) this.persisted = await storage.persist();
		} catch {
			this.persisted = false;
		}
	}

	async refreshEstimate(): Promise<void> {
		try {
			const estimate = await this.storage?.estimate?.();
			if (!estimate) return;
			this.usage = estimate.usage ?? null;
			this.quota = estimate.quota ?? null;
		} catch {
			// no estimate available
		}
	}

	/** A change could not be queued; true when the cause was a quota error. */
	noteQueueFailure(err: unknown): boolean {
		this.changesNotSaved = true;
		return this.noteWriteError(err);
	}

	noteQueued() {
		this.changesNotSaved = false;
	}

	/** A write went through, so whatever ran out of room has been freed. */
	noteWriteOk() {
		this.quotaExceeded = false;
	}

	/** Records a failed mirror write; true when it was a quota error. */
	noteWriteError(err: unknown): boolean {
		if (!isQuotaError(err)) return false;
		this.quotaExceeded = true;
		return true;
	}
}
