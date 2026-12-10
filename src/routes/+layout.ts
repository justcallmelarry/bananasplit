import { browser } from '$app/env';
import { config } from '#lib/config.svelte.js';
import { initRepo } from '#lib/repo/index.js';

export const ssr = false;
export const prerender = false;

export function load() {
	// The prerendered landing page runs this at build time too, with nothing to sync or fetch.
	if (!browser) return;
	initRepo();
	void config.load();
}
