import { pb } from '#lib/pocketbase.js';

/**
 * Online-only member management (bananasplit#27). Every call answers 204; failures are
 * `ClientResponseError`s, read with `memberErrorMessage` (`#lib/groups/members.ts`). Leaving a
 * group is `leaveGroup` in `#lib/api/groups.ts`.
 */

const group = (groupId: string) => `/api/bananasplit/groups/${encodeURIComponent(groupId)}`;

export async function removeMember(groupId: string, userId: string): Promise<void> {
	await pb.send(`${group(groupId)}/members/${encodeURIComponent(userId)}/remove`, {
		method: 'POST'
	});
}

export async function transferOwnership(groupId: string, userId: string): Promise<void> {
	await pb.send(`${group(groupId)}/transfer-ownership`, { method: 'POST', body: { userId } });
}

/** Links a guest to a member who has no participant; without `userId`, to the signed-in user. */
export async function linkParticipant(
	groupId: string,
	participantId: string,
	userId?: string
): Promise<void> {
	await pb.send(`${group(groupId)}/participants/${encodeURIComponent(participantId)}/link`, {
		method: 'POST',
		body: userId ? { userId } : {}
	});
}

export async function unlinkParticipant(groupId: string, participantId: string): Promise<void> {
	await pb.send(`${group(groupId)}/participants/${encodeURIComponent(participantId)}/unlink`, {
		method: 'POST'
	});
}
