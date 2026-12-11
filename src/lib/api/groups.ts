import { pb } from '#lib/pocketbase.js';
import type { GroupFormValues } from '#lib/schemas.js';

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
 * Saves the group form of an existing group: the group's fields and its whole participant list
 * (entries with an `id` are kept or renamed, entries without are new, missing ones are deleted).
 * Failures are `ClientResponseError`s; field errors carry the schema keys by path, and a 409
 * names the participant that cannot be removed (`participantInUse`, `participantLinked`).
 */
export async function updateGroup(groupId: string, values: GroupFormValues): Promise<void> {
	await pb.send(`/api/bananasplit/groups/${encodeURIComponent(groupId)}`, {
		method: 'PUT',
		body: {
			name: values.name,
			information: values.information ?? '',
			currency: values.currency,
			currencyCode: values.currencyCode ?? '',
			participants: values.participants.map(({ id, name }) => (id ? { id, name } : { name }))
		}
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
