export type PendingChange = {
	id: string;
	/** What the change does, for example "Added Dinner". */
	label: string;
	/** The group it belongs to, when more than one is open. */
	group?: string;
	/** `failed` changes need the user: the server refused them or they conflict. */
	state: 'pending' | 'failed';
	error?: string;
	createdAt: number;
};

/**
 * Changes made on this device that the server has not accepted yet. The outbox
 * (bananasplit#58) keeps this list current; the navbar indicator, the sync sheet and the
 * sign-out confirmation read it.
 */
class PendingChanges {
	items = $state<PendingChange[]>([]);

	get count() {
		return this.items.length;
	}

	get failedCount() {
		return this.items.filter((item) => item.state === 'failed').length;
	}

	replace(items: PendingChange[]) {
		this.items = items;
	}
}

export const pendingChanges = new PendingChanges();

/** "1 unsynced change" / "3 unsynced changes". */
export function unsyncedChanges(count: number): string {
	return `${count} unsynced ${count === 1 ? 'change' : 'changes'}`;
}
