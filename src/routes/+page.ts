import { redirect } from '@sveltejs/kit';
import { pb } from '#lib/pocketbase.js';

/**
 * `/` has no page of its own: the stored session decides, synchronously and without the network
 * (so it works offline), before anything is painted. A stored session goes to the groups, whether
 * or not it is still valid; the groups page finds that out. Anyone else sees the landing page.
 */
export function load() {
	redirect(307, pb.authStore.token && pb.authStore.record ? '/groups' : '/landing');
}
