import { m } from './i18n/index.svelte.js';
import type { RateSource } from './rates/rate-cache.js';
import type { OpFailure, OpStatus, OpType } from './outbox/types.js';

export type PendingChange = {
	/** The queued change's `opId`. */
	id: string;
	/** What the change does, for example "Added Dinner". */
	label: string;
	/** The group's name. */
	group?: string;
	groupId?: string;
	expenseId?: string;
	type?: OpType;
	/** `failed` and `conflict` changes need the user. */
	state: OpStatus;
	failure?: OpFailure | null;
	error?: string;
	/** How the exchange rate of the expense was found; shown when it was not the server's own. */
	rateSource?: RateSource;
	createdAt: number;
};

/**
 * Changes made on this device that the server has not accepted yet, as the navbar indicator,
 * the sync sheet and the sign-out confirmation read them. The repo binds its outbox here while
 * somebody is signed in.
 */
class PendingChanges {
	private source = $state<() => PendingChange[]>(() => []);

	get items(): PendingChange[] {
		return this.source();
	}

	get count() {
		return this.items.length;
	}

	/** Changes the user has to act on. */
	get attentionCount() {
		return this.items.filter((item) => item.state === 'failed' || item.state === 'conflict').length;
	}

	bind(source: () => PendingChange[]) {
		this.source = source;
	}

	unbind() {
		this.source = () => [];
	}

	/** For tests and the style guide. */
	replace(items: PendingChange[]) {
		this.source = () => items;
	}
}

export const pendingChanges = new PendingChanges();

/** "1 unsynced change" / "3 unsynced changes". */
export function unsyncedChanges(count: number): string {
	return m('Sync.unsyncedChanges', { count });
}
