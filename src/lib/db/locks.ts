export type LockApi = Pick<LockManager, 'request'>;

export type LockResult<T> = { ran: true; value: T } | { ran: false };

/**
 * Runs `fn` only if no other tab of this user is syncing the same `scope` (the overview, or one
 * group): different scopes in one tab must not block each other. Another tab holding the lock is
 * already writing the same data, and this tab sees the result through its live queries, so it
 * skips instead of waiting. Without the Web Locks API every tab syncs.
 */
export async function withSyncLock<T>(
	userId: string,
	scope: string,
	fn: () => Promise<T>,
	locks: LockApi | undefined = typeof navigator === 'undefined' ? undefined : navigator.locks
): Promise<LockResult<T>> {
	if (!locks) return { ran: true, value: await fn() };
	return locks.request(
		`bananasplit:sync:${userId}:${scope}`,
		{ ifAvailable: true },
		async (lock): Promise<LockResult<T>> =>
			lock ? { ran: true, value: await fn() } : { ran: false }
	);
}
