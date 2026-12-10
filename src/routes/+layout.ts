import { config } from '#lib/config.svelte.js';
import { initRepo } from '#lib/repo/index.js';

export const ssr = false;
export const prerender = false;

export function load() {
	initRepo();
	void config.load();
}
