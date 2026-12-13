import { redirect } from '@sveltejs/kit';
import { addExpenseTarget } from '#lib/groups/last-group.js';
import { pb } from '#lib/pocketbase.js';

/**
 * The target of the installed app's "Add expense" shortcut. It reads only the device, so it works
 * offline: the last group opened by the signed-in user, else the group list.
 */
export function load() {
	redirect(307, addExpenseTarget(pb.authStore.record?.id));
}
