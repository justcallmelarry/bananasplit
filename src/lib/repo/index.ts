import { auth } from '../auth.svelte.js';
import { connectivity } from '../connectivity/connectivity.svelte.js';
import { pb } from '../pocketbase.js';
import { PocketBaseRealtime } from './pb-realtime.js';
import { PocketBaseRemote } from './pb-remote.js';
import { Repo } from './repo.svelte.js';

function browserFlags(): Storage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

export const repo = new Repo({
	remote: new PocketBaseRemote(pb),
	realtime: new PocketBaseRealtime(pb),
	flags: browserFlags(),
	signals: {
		canSync: () => !auth.needsReauth,
		online: () => connectivity.online,
		reachable: (ok) => (ok ? connectivity.reportSuccess() : connectivity.reportFailure()),
		authRejected: () => void auth.reject()
	}
});

let started = false;

/** Binds the repo to the stored session and follows sign-in, sign-out and user switches. */
export function initRepo(): Repo {
	if (started) return repo;
	started = true;
	void repo.switchUser(pb.authStore.record?.id ?? null);
	pb.authStore.onChange((_token, record) => void repo.switchUser(record?.id ?? null));

	// Signing in again after a rejection, and the server coming back, are the moments to catch up.
	auth.onRecovered(() => void repo.refreshAll());
	connectivity.onReconnect(() => {
		void auth.refresh();
		void repo.refreshAll();
	});
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') void repo.outbox?.kick();
	});
	// A token can run out while the app sits open offline, with nothing else to notice it.
	setInterval(() => auth.checkExpiry(), 60_000);
	connectivity.start();
	return repo;
}

export type { Repo } from './repo.svelte.js';
export type { GroupStore } from './group-store.svelte.js';
export type { GroupsStore } from './groups-store.svelte.js';
