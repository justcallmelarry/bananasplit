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
