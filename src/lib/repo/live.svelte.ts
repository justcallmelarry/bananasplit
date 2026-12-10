import { liveQuery } from 'dexie';

/**
 * A Dexie live query as runes state: `value` starts as `initial`, `ready` flips once IndexedDB
 * has answered, and every later change to the queried rows (from any tab) updates `value`.
 */
export class Live<T> {
	value = $state<T>() as T;
	ready = $state(false);
	error = $state<unknown>(null);
	private subscription: { unsubscribe(): void } | null;

	constructor(querier: () => T | Promise<T>, initial: T) {
		this.value = initial;
		this.subscription = liveQuery(querier).subscribe({
			next: (value) => {
				this.value = value;
				this.ready = true;
			},
			error: (err) => {
				this.error = err;
			}
		});
	}

	dispose() {
		this.subscription?.unsubscribe();
		this.subscription = null;
	}
}
