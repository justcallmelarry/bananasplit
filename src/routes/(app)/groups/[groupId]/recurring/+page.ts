import { redirect } from '@sveltejs/kit';
import { recurringPath } from '#lib/groups/shell.js';

// The recurring list moved to the Information tab; old links and bookmarks land there.
export function load({ params, url }) {
	redirect(307, `${recurringPath(params.groupId)}${url.search}`);
}
