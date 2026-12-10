import { pb } from '../pocketbase.js';
import { PocketBaseRemote } from './pb-remote.js';
import { Repo } from './repo.svelte.js';

function browserFlags(): Storage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

export const repo = new Repo({ remote: new PocketBaseRemote(pb), flags: browserFlags() });

let started = false;

/** Binds the repo to the stored session and follows sign-in, sign-out and user switches. */
export function initRepo(): Repo {
	if (started) return repo;
	started = true;
	void repo.switchUser(pb.authStore.record?.id ?? null);
	pb.authStore.onChange((_token, record) => void repo.switchUser(record?.id ?? null));
	return repo;
}

export type { Repo } from './repo.svelte.js';
export type { GroupStore } from './group-store.svelte.js';
export type { GroupsStore } from './groups-store.svelte.js';
