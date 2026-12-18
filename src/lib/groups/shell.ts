export const GROUP_TABS = [
	{ key: 'expenses' },
	{ key: 'balances' },
	{ key: 'stats' },
	{ key: 'activity' },
	{ key: 'information' },
	{ key: 'settings' }
] as const;

export type GroupTabKey = (typeof GROUP_TABS)[number]['key'];

export const tabPath = (groupId: string, tab: GroupTabKey) => `/groups/${groupId}/${tab}`;

/** The recurring expenses are a section of the Information tab. */
export const recurringPath = (groupId: string) => tabPath(groupId, 'information');

/** The recurring list with one series shown and highlighted, whatever its status. */
export const seriesPath = (groupId: string, seriesId: string) =>
	`${recurringPath(groupId)}?series=${encodeURIComponent(seriesId)}`;

/** The expense list limited to the occurrences of one series. */
export const occurrencesPath = (groupId: string, seriesId: string) =>
	`${tabPath(groupId, 'expenses')}?series=${encodeURIComponent(seriesId)}`;

/** The Deleted tab of the expense list (bananasplit#177). */
export const deletedExpensesPath = (groupId: string) =>
	`${tabPath(groupId, 'expenses')}?view=deleted`;

/** An expense's own page; its form is `expenseEditPath`. */
export const expensePath = (groupId: string, expenseId: string) =>
	`${tabPath(groupId, 'expenses')}/${expenseId}`;

/** `from: 'list'` sends the form back to the list instead of the expense's page. */
export const expenseEditPath = (groupId: string, expenseId: string, from?: 'list') =>
	`${expensePath(groupId, expenseId)}/edit${from ? `?from=${from}` : ''}`;

/**
 * The tab a path belongs to; deeper paths such as `expenses/new` keep their tab highlighted, and
 * the old recurring path, which redirects to Information, counts as that tab.
 */
export function activeTab(pathname: string, groupId: string): GroupTabKey | null {
	const prefix = `/groups/${groupId}/`;
	if (!pathname.startsWith(prefix)) return null;
	const [segment] = pathname.slice(prefix.length).split('/');
	if (segment === 'recurring') return 'information';
	return GROUP_TABS.find((tab) => tab.key === segment)?.key ?? null;
}

/**
 * Whether the path is one of the group's own pages (`/groups/<id>/<page>`). Deeper pages, such as
 * the expense form, carry their own back link, so the group header leaves its arrow out there.
 */
export function isGroupRoot(pathname: string, groupId: string): boolean {
	const prefix = `/groups/${groupId}/`;
	if (!pathname.startsWith(prefix)) return false;
	return !pathname.slice(prefix.length).replace(/\/$/, '').includes('/');
}

export type ShellState =
	/** The group and its data are in the mirror: render it, whatever the network is doing. */
	| 'ready'
	/** Waiting for the mirror, or for the first answer from the server. */
	| 'loading'
	/** A completed sync says the group does not exist or the user is not a member. */
	| 'missing'
	/** Not in the mirror and the server could not be asked, so nothing can be said about it. */
	| 'unavailable';

/**
 * Only a successful sync may call a group missing; a failed or offline one never redirects to
 * the 404 page.
 */
export function shellState(input: {
	hasGroup: boolean;
	groupSynced: boolean;
	mirrorReady: boolean;
	syncStatus: 'idle' | 'syncing' | 'offline' | 'error';
	lastSyncedAt: number | null;
}): ShellState {
	if (input.hasGroup) {
		if (input.groupSynced) return 'ready';
		// Only the overview has been mirrored: its expenses arrive with the first sync of the group.
		return input.syncStatus === 'offline' || input.syncStatus === 'error' ? 'ready' : 'loading';
	}
	if (!input.mirrorReady) return 'loading';
	if (input.syncStatus === 'offline' || input.syncStatus === 'error') return 'unavailable';
	if (input.syncStatus === 'idle' && input.lastSyncedAt !== null) return 'missing';
	return 'loading';
}

/** The participant linked to the signed-in user. */
export function findActiveParticipant<P extends { user: string }>(
	participants: readonly P[],
	userId: string | null | undefined
): P | undefined {
	return userId ? participants.find((p) => p.user === userId) : undefined;
}
