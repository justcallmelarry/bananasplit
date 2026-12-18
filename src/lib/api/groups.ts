import { pb } from '#lib/pocketbase.js';
import type { GroupDetailsValues, GroupFormValues } from '#lib/schemas.js';

const group = (groupId: string) => `/api/bananasplit/groups/${encodeURIComponent(groupId)}`;

/**
 * Online-only group administration (ARCHITECTURE.md, Offline-first), so these call the custom
 * routes directly rather than going through `#lib/repo`.
 */

/**
 * Creates a group with its participants and links the signed-in user to `participants[me]`.
 * Failures are `ClientResponseError`s; field errors carry the schema keys by path
 * (`participants.2.name`), read them with `pbFieldCodes`.
 */
export async function createGroup(values: GroupFormValues, me: number): Promise<string> {
	const { id } = await pb.send<{ id: string }>('/api/bananasplit/groups', {
		method: 'POST',
		body: {
			name: values.name,
			information: values.information ?? '',
			currency: values.currency,
			currencyCode: values.currencyCode ?? '',
			participants: values.participants.map(({ name }) => ({ name })),
			me
		}
	});
	return id;
}

/**
 * Removes the signed-in user from the group; their participant stays as a guest, so balances do
 * not change. 409 for the owner (`ownerMustTransfer`, `soleOwner`).
 */
export async function leaveGroup(groupId: string): Promise<void> {
	await pb.send(`/api/bananasplit/groups/${encodeURIComponent(groupId)}/leave`, {
		method: 'POST'
	});
}

/**
 * Saves the group's own fields (name, information, currency). Participants have their own
 * requests below, so two people editing at once do not overwrite each other's list. Failures are
 * `ClientResponseError`s; field errors carry the schema keys.
 */
export async function updateGroup(groupId: string, values: GroupDetailsValues): Promise<void> {
	await pb.send(group(groupId), {
		method: 'PUT',
		body: {
			name: values.name,
			information: values.information ?? '',
			currency: values.currency,
			currencyCode: values.currencyCode ?? ''
		}
	});
}

/** Replaces the categories the group hides from its expense form (the whole list). */
export async function setHiddenCategories(groupId: string, categories: string[]): Promise<void> {
	await pb.send(`${group(groupId)}/hidden-categories`, { method: 'PUT', body: { categories } });
}

/** Turns the group's pairwise debts on or off (bananasplit#170). */
export async function setPairwiseDebts(groupId: string, pairwise: boolean): Promise<void> {
	await pb.send(`${group(groupId)}/pairwise-debts`, { method: 'PUT', body: { pairwise } });
}

/**
 * Adds a guest to the group and returns its id. Field errors on `name`: `duplicateParticipantName`
 * (case-insensitive), `groupFull`, or the schema keys.
 */
export async function addParticipant(groupId: string, name: string): Promise<string> {
	const { id } = await pb.send<{ id: string }>(`${group(groupId)}/participants`, {
		method: 'POST',
		body: { name }
	});
	return id;
}

/** Renames a participant, linked to an account or not. Same field errors as `addParticipant`. */
export async function renameParticipant(
	groupId: string,
	participantId: string,
	name: string
): Promise<void> {
	await pb.send(`${group(groupId)}/participants/${encodeURIComponent(participantId)}`, {
		method: 'PATCH',
		body: { name }
	});
}

/**
 * Removes a guest. 409 with `participantInUse` when expenses name them and `participantLinked`
 * when they are linked to an account; 404 when they are already gone.
 */
export async function removeParticipant(groupId: string, participantId: string): Promise<void> {
	await pb.send(`${group(groupId)}/participants/${encodeURIComponent(participantId)}`, {
		method: 'DELETE'
	});
}

/**
 * Leaves a guest out of new expenses and recurring occurrences; their balance and history stay.
 * 409 `participantLinked` when they are linked to an account.
 */
export async function deactivateParticipant(groupId: string, participantId: string): Promise<void> {
	await pb.send(`${group(groupId)}/participants/${encodeURIComponent(participantId)}/deactivate`, {
		method: 'POST'
	});
}

/** Takes a deactivated participant back into new expenses. */
export async function activateParticipant(groupId: string, participantId: string): Promise<void> {
	await pb.send(`${group(groupId)}/participants/${encodeURIComponent(participantId)}/activate`, {
		method: 'POST'
	});
}

/** Gives the group a new invite key (owner only) and returns it; the old link stops working. */
export async function regenerateInvite(groupId: string): Promise<string> {
	const { inviteKey } = await pb.send<{ inviteKey: string }>(
		`/api/bananasplit/groups/${encodeURIComponent(groupId)}/invite/regenerate`,
		{ method: 'POST' }
	);
	return inviteKey;
}

/**
 * Schedules the group for deletion (owner only, and only when the server has it turned on). The
 * group turns read-only until the returned date, `YYYY-MM-DD HH:MM:SS.mmmZ`, and can be restored
 * until then.
 */
export async function scheduleGroupDeletion(groupId: string): Promise<string> {
	const { deleteAt } = await pb.send<{ deleteAt: string }>(
		`/api/bananasplit/groups/${encodeURIComponent(groupId)}/delete`,
		{ method: 'POST' }
	);
	return deleteAt;
}

/** Takes a group back from a scheduled deletion (owner only). 409 `expired` after the date. */
export async function restoreGroup(groupId: string): Promise<void> {
	await pb.send(`/api/bananasplit/groups/${encodeURIComponent(groupId)}/restore`, {
		method: 'POST'
	});
}

/** Archives the group (owner only) and returns the date. The group stays open. */
export async function archiveGroup(groupId: string): Promise<string> {
	const { archivedAt } = await pb.send<{ archivedAt: string }>(
		`/api/bananasplit/groups/${encodeURIComponent(groupId)}/archive`,
		{ method: 'POST' }
	);
	return archivedAt;
}

/** Takes the group out of the archive (owner only). */
export async function unarchiveGroup(groupId: string): Promise<void> {
	await pb.send(`/api/bananasplit/groups/${encodeURIComponent(groupId)}/archive`, {
		method: 'DELETE'
	});
}

/** Mails the group's invite link to an address (any member). Answers the same whoever the address is. */
export async function sendInviteEmail(groupId: string, email: string): Promise<void> {
	await pb.send(`/api/bananasplit/invite-email/${encodeURIComponent(groupId)}`, {
		method: 'POST',
		body: { email },
		requestKey: null
	});
}
