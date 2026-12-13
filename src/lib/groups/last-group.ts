const key = (userId: string) => `bananasplit:last-group:${userId}`;

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

/** Remembers the group a person last opened on this device, for the "Add expense" shortcut. */
export function rememberGroup(
	userId: string,
	groupId: string,
	storage: Pick<Storage, 'setItem'> | null = defaultStorage()
): void {
	try {
		storage?.setItem(key(userId), groupId);
	} catch {
		// private mode or a full disk: the shortcut then opens the group list
	}
}

/** The group `rememberGroup` stored for this person, or null. */
export function lastGroup(
	userId: string,
	storage: Pick<Storage, 'getItem'> | null = defaultStorage()
): string | null {
	try {
		const id = storage?.getItem(key(userId)) ?? '';
		return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
	} catch {
		return null;
	}
}

/** Where the installed app's "Add expense" shortcut goes: the last group's new-expense form, else the groups. */
export function addExpenseTarget(userId: string | undefined, storage?: Pick<Storage, 'getItem'>) {
	const groupId = userId ? lastGroup(userId, storage) : null;
	return groupId ? `/groups/${groupId}/expenses/create` : '/groups';
}
