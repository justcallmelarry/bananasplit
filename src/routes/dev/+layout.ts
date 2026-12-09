import { error } from '@sveltejs/kit';

/** Development-only pages (style guide). */
export function load() {
	if (!import.meta.env.DEV) error(404, 'Not found');
}
