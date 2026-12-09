import { redirect } from '@sveltejs/kit';
import { pb } from '#lib/pocketbase.js';

export function load() {
	redirect(307, pb.authStore.token ? '/groups' : '/landing');
}
