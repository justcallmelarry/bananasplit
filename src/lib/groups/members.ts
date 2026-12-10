import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '../pb-errors.js';
import type { GroupRow, ParticipantRow } from '../db/types.js';

export type MemberRow = {
	userId: string;
	/** The participant linked to this account, null when the member has none yet. */
	participantId: string | null;
	name: string | null;
	isOwner: boolean;
	isYou: boolean;
};

/**
 * The group's members with who they are in it. Names come from participants, never from
 * accounts: other users' emails and names are not readable. The owner is listed first, then
 * members by name, then those who have not picked a participant.
 */
export function buildMemberRows(input: {
	group: Pick<GroupRow, 'members' | 'owner'>;
	participants: readonly Pick<ParticipantRow, 'id' | 'name' | 'user'>[];
	userId: string;
}): MemberRow[] {
	const byUser = new Map(input.participants.filter((p) => p.user).map((p) => [p.user, p]));
	const rows = input.group.members.map((userId): MemberRow => {
		const participant = byUser.get(userId);
		return {
			userId,
			participantId: participant?.id ?? null,
			name: participant?.name ?? null,
			isOwner: userId === input.group.owner,
			isYou: userId === input.userId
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

const MESSAGES: Record<string, string> = {
	ownerMustTransfer: 'Make someone else the owner before you leave.',
	soleOwner: "You're the only member. Deleting the group isn't available yet.",
	ownerCannotBeRemoved: "The owner can't be removed.",
	participantTaken: 'Someone is already linked to that participant.',
	userHasParticipant: 'This member already has a participant.',
	notLinked: 'That participant is not linked to an account.',
	notMember: 'That person is no longer a member of this group.',
	alreadyOwner: 'That member is already the owner.'
};

/** A sentence for a failed member action, from the server's code or the HTTP status. */
export function memberErrorMessage(err: unknown, fallback: string): string {
	if (isNetworkError(err)) return "You're offline. Changing members needs a connection.";
	if (isRateLimited(err)) return 'Too many requests. Wait a moment and try again.';
	for (const code of Object.values(pbFieldCodes(err))) if (MESSAGES[code]) return MESSAGES[code];
	switch (errorStatus(err)) {
		case 403:
			return 'Only the owner can do this.';
		case 404:
			return 'That member or participant is no longer in the group. Reload and try again.';
		default:
			return fallback;
	}
}
