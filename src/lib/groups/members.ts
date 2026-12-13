import { config } from '../config.svelte.js';
import { m, mTry } from '../i18n/index.svelte.js';
import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '../pb-errors.js';
import type { ActivityRow, GroupRow, ParticipantRow } from '../db/types.js';
import { activityTime } from './activity-view.js';

export type MemberRow = {
	userId: string;
	/** The participant linked to this account, null when the member has none yet. */
	participantId: string | null;
	name: string | null;
	isOwner: boolean;
	isYou: boolean;
	/** When the account last did something in the group, as far as the mirrored activity goes back. */
	lastActiveAt: number | null;
};

/** The time of each account's newest activity row, in milliseconds; system rows have no account. */
export function lastActivityByUser(
	activities: readonly Pick<ActivityRow, 'user' | 'time'>[]
): Map<string, number> {
	const latest = new Map<string, number>();
	for (const { user, time } of activities) {
		if (!user) continue;
		const at = activityTime(time).getTime();
		if (!Number.isNaN(at) && at > (latest.get(user) ?? -Infinity)) latest.set(user, at);
	}
	return latest;
}

/**
 * The group's members with who they are in it. Names come from participants, never from
 * accounts: other users' emails and names are not readable. The owner is listed first, then
 * members by name, then those who have not picked a participant.
 */
export function buildMemberRows(input: {
	group: Pick<GroupRow, 'members' | 'owner'>;
	participants: readonly Pick<ParticipantRow, 'id' | 'name' | 'user'>[];
	userId: string;
	activities?: readonly Pick<ActivityRow, 'user' | 'time'>[];
}): MemberRow[] {
	const lastActive = lastActivityByUser(input.activities ?? []);
	const byUser = new Map(input.participants.filter((p) => p.user).map((p) => [p.user, p]));
	const rows = input.group.members.map((userId): MemberRow => {
		const participant = byUser.get(userId);
		return {
			userId,
			participantId: participant?.id ?? null,
			name: participant?.name ?? null,
			isOwner: userId === input.group.owner,
			isYou: userId === input.userId,
			lastActiveAt: lastActive.get(userId) ?? null
		};
	});
	const rank = (row: MemberRow) => (row.isOwner ? 0 : row.name === null ? 2 : 1);
	return rows.sort(
		(a, b) =>
			rank(a) - rank(b) ||
			(a.name ?? '').localeCompare(b.name ?? '') ||
			a.userId.localeCompare(b.userId)
	);
}

export type MemberAction = 'makeOwner' | 'remove' | 'unlink' | 'link';

/**
 * What the signed-in user may do from a member's row: the owner manages everyone, a member only
 * their own link. Mirrors the server, which decides in the end.
 */
export function memberActions(
	row: MemberRow,
	viewerIsOwner: boolean,
	hasGuests: boolean
): MemberAction[] {
	if (!viewerIsOwner && !row.isYou) return [];
	const actions: MemberAction[] = [];
	if (viewerIsOwner && !row.isYou) actions.push('makeOwner');
	if (row.participantId) actions.push('unlink');
	else if (hasGuests) actions.push('link');
	if (viewerIsOwner && !row.isYou) actions.push('remove');
	return actions;
}

const MEMBER_CODES = new Set([
	'ownerMustTransfer',
	'soleOwner',
	'ownerCannotBeRemoved',
	'participantTaken',
	'userHasParticipant',
	'notLinked',
	'notMember',
	'alreadyOwner'
]);

/** A sentence for a failed member action, from the server's code or the HTTP status. */
export function memberErrorMessage(err: unknown, fallback: string): string {
	if (isNetworkError(err)) return m('MemberErrors.offline');
	if (isRateLimited(err)) return m('MemberErrors.rateLimited');
	for (const code of Object.values(pbFieldCodes(err))) {
		if (code === 'soleOwner' && !config.current.enableGroupDeletion) {
			return m('MemberErrors.soleOwnerNoDeletion');
		}
		const message = MEMBER_CODES.has(code) ? mTry(`MemberErrors.${code}`) : undefined;
		if (message) return message;
	}
	switch (errorStatus(err)) {
		case 403:
			return m('MemberErrors.forbidden');
		case 404:
			return m('MemberErrors.notFound');
		default:
			return fallback;
	}
}
