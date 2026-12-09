import { config } from '#lib/config.svelte.js';

export const ssr = false;
export const prerender = false;

export function load() {
	void config.load();
}
