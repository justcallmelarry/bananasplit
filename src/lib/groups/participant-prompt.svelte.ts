type PromptStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const key = (userId: string, groupId: string) =>
	`bananasplit:participant-prompt-closed:${userId}:${groupId}`;

function defaultStorage(): PromptStorage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

// Bumped on every change, so a `$derived` that read `promptClosed` reads it again.
const changes = $state({ count: 0 });

/**
 * Whether this member closed "Who are you in this group?" on this device. A member may stay
 * without a participant (an account kept for the API, say), so the picker opens by itself only
 * until it is closed once.
 */
export function promptClosed(
	userId: string,
	groupId: string,
	storage: PromptStorage | null = defaultStorage()
): boolean {
	void changes.count;
	try {
		return storage?.getItem(key(userId, groupId)) === '1';
	} catch {
		return false;
	}
}

export function closePrompt(
	userId: string,
	groupId: string,
	storage: PromptStorage | null = defaultStorage()
): void {
	try {
		storage?.setItem(key(userId, groupId), '1');
	} catch {
		// private mode or a full disk: the picker then opens again next time
	}
	changes.count++;
}

/** Lets the picker open by itself again, as "Change who I am" does. */
export function reopenPrompt(
	userId: string,
	groupId: string,
	storage: PromptStorage | null = defaultStorage()
): void {
	try {
		storage?.removeItem(key(userId, groupId));
	} catch {
		// nothing stored, nothing to remove
	}
	changes.count++;
}
