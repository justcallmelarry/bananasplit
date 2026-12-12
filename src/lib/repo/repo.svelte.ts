import {
	deleteMirror,
	deleteOtherMirrors,
	MirrorDb,
	SCHEMA_VERSIONS,
	type SchemaVersion
} from '../db/database.js';
import type { LockApi } from '../db/locks.js';
import { StorageHealth, type StorageApi } from '../db/storage-health.svelte.js';
import { setMeta } from '../db/write.js';
import type { StoreContext } from './context.js';
import { GroupStore } from './group-store.svelte.js';
import { GroupsStore } from './groups-store.svelte.js';
import { OutboxStore } from './outbox-store.svelte.js';
import { LiveUpdates } from './live-updates.js';
import { DocumentFilesStore } from './document-files-store.js';
import { PendingDocumentsStore } from './pending-documents-store.js';
import { RatesStore } from './rates-store.js';
import { pendingChanges } from '../pending-changes.svelte.js';
import type { ActivityRow } from '../db/types.js';
import type { RealtimeSource } from './realtime.js';
import type { RemoteSource } from './remote.js';
import { NO_SIGNALS, type SyncSignals } from './sync-signals.js';

type Flags = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type RepoDeps = {
	remote: RemoteSource;
	/** Live nudges about the group on screen; without it the app only pulls when asked to. */
	realtime?: RealtimeSource;
	/** Small marker per user that a first sync completed; survives the browser evicting IndexedDB. */
	flags?: Flags | null;
	storage?: StorageApi;
	locks?: LockApi;
	now?: () => number;
	versions?: SchemaVersion[];
	/** How syncing learns about the session and the connection, and reports back. */
	signals?: SyncSignals;
};

export const syncedFlag = (userId: string) => `bananasplit:synced:${userId}`;

/**
 * The only door to synced data. Owns the signed-in user's IndexedDB mirror and hands out the
 * stores the UI reads and writes through. Signing out or switching user deletes the mirror.
 */
export class Repo {
	/** Set when the browser evicted the mirror and a full resync was started. */
	notice = $state<'evicted' | null>(null);
	readonly health: StorageHealth;

	private userId: string | null = null;
	private db: MirrorDb | null = null;
	private overview = $state.raw<GroupsStore | null>(null);
	/** The signed-in user's queued changes and the runner that sends them. */
	outbox = $state.raw<OutboxStore | null>(null);
	/** Receipt photos picked offline (bananasplit#60) and saved exchange rates. */
	pendingDocuments = $state.raw<PendingDocumentsStore | null>(null);
	rates = $state.raw<RatesStore | null>(null);
	/** Pictures of synced documents kept for offline viewing (bananasplit#84). */
	documentFiles = $state.raw<DocumentFilesStore | null>(null);
	private readonly groupStores = new Map<string, GroupStore>();
	private live: LiveUpdates | null = null;
	/** Bumped when a group store is added, so `lastSyncedAt` and `syncing` notice it. */
	private storeVersion = $state(0);
	private readonly flags: Flags | null;

	constructor(private readonly deps: RepoDeps) {
		this.flags = deps.flags ?? null;
		this.health = new StorageHealth(deps.storage);
	}

	/** Dismisses the notice that the browser cleared the device's copy. */
	dismissNotice(): void {
		this.notice = null;
	}

	get currentUserId() {
		return this.userId;
	}

	/** The user's groups, preferences and the categories. */
	get groups(): GroupsStore {
		if (!this.overview) throw new Error('Repo is not open: nobody is signed in');
		return this.overview;
	}

	/** One group's store; created (and revalidated from the server) on first use. */
	group(groupId: string): GroupStore {
		const ctx = this.context();
		let store = this.groupStores.get(groupId);
		if (!store) {
			const created = new GroupStore(groupId, ctx);
			store = created;
			this.groupStores.set(groupId, created);
			// Deferred: a component may create the store while Svelte is evaluating a derived value.
			queueMicrotask(() => {
				this.storeVersion++;
				void created.refresh();
			});
		}
		return store;
	}

	/**
	 * Keeps `groupId` current while it is on screen (bananasplit#44); call the returned function
	 * when it no longer is. `onOthersActivity` hears of what other people did, once it is pulled.
	 */
	watchGroup(groupId: string, onOthersActivity?: (activity: ActivityRow) => void): () => void {
		const { realtime } = this.deps;
		if (!realtime || !this.userId) return () => {};
		this.live ??= new LiveUpdates({
			source: realtime,
			userId: this.userId,
			refresh: async (id) => this.group(id).refresh(),
			isKnown: async (id, event) => this.group(id).isKnown(event),
			visible: () => typeof document === 'undefined' || document.visibilityState === 'visible'
		});
		return this.live.watch(groupId, onOthersActivity);
	}

	/** How many groups are watched live right now. */
	get watching(): number {
		return this.live?.active ?? 0;
	}

	/** When anything last synced successfully, null before the first time. */
	get lastSyncedAt(): number | null {
		void this.storeVersion;
		const times = [this.overview, ...this.groupStores.values()]
			.map((store) => store?.sync.lastSyncedAt ?? null)
			.filter((time): time is number => time !== null);
		return times.length ? Math.max(...times) : null;
	}

	/** Something is being fetched from the server right now. */
	get syncing(): boolean {
		void this.storeVersion;
		return (
			this.outbox?.running === true ||
			[this.overview, ...this.groupStores.values()].some(
				(store) => store?.sync.status === 'syncing'
			)
		);
	}

	/** Revalidates the overview and every open group, for example when the connection returns. */
	async refreshAll(): Promise<void> {
		if (!this.userId) return;
		void this.outbox?.kick();
		await Promise.all([
			this.groups.refresh(),
			...[...this.groupStores.values()].map((s) => s.refresh())
		]);
	}

	/** Releases the mirror without deleting it, like a page being closed. */
	close(): void {
		this.teardown();
		this.userId = null;
	}

	/**
	 * Binds the repo to `userId` (null = signed out). The previous user's mirror is deleted, as is
	 * any other leftover mirror on this origin. The new mirror is usable immediately; the
	 * returned promise settles when the old data is gone.
	 */
	switchUser(userId: string | null): Promise<void> {
		if (userId === this.userId) return Promise.resolve();
		const previous = this.userId;
		this.teardown();
		this.userId = userId;
		this.notice = null;

		if (userId) {
			const db = new MirrorDb(userId, this.deps.versions ?? SCHEMA_VERSIONS);
			this.db = db;
			this.overview = new GroupsStore(this.context());
			const outbox = new OutboxStore(this.context(), {
				onGroupSettled: (groupId) => void this.groupStores.get(groupId)?.refresh()
			});
			this.outbox = outbox;
			const pending = new PendingDocumentsStore(this.context());
			this.pendingDocuments = pending;
			this.rates = new RatesStore(this.context());
			this.documentFiles = new DocumentFilesStore(this.context());
			void pending.sweep().catch(() => {});
			pendingChanges.bind(() => outbox.items);
			void outbox.kick();
			void this.checkEviction(db, userId).then(() => {
				if (this.db === db) void this.overview?.refresh();
			});
		}
		return this.wipe(previous, userId);
	}

	private context(): StoreContext {
		const { db, userId } = this;
		if (!db || !userId) throw new Error('Repo is not open: nobody is signed in');
		return {
			db,
			userId,
			remote: this.deps.remote,
			health: this.health,
			locks: this.deps.locks,
			now: this.deps.now ?? Date.now,
			signals: this.deps.signals ?? NO_SIGNALS,
			kickOutbox: () => void this.outbox?.kick(),
			onOverviewSynced: () => this.markSynced(db, userId)
		};
	}

	private teardown() {
		this.live?.dispose();
		this.live = null;
		this.overview?.dispose();
		this.outbox?.dispose();
		this.outbox = null;
		this.pendingDocuments?.dispose();
		this.pendingDocuments = null;
		this.rates = null;
		this.documentFiles?.dispose();
		this.documentFiles = null;
		pendingChanges.unbind();
		for (const store of this.groupStores.values()) store.dispose();
		this.groupStores.clear();
		this.overview = null;
		this.db?.close();
		this.db = null;
	}

	private async wipe(previous: string | null, current: string | null) {
		if (previous) this.flags?.removeItem(syncedFlag(previous));
		if (previous) await deleteMirror(previous);
		await deleteOtherMirrors(current);
	}

	/**
	 * The flag says a sync once completed; an empty mirror next to it means the browser evicted
	 * the data (Safari does after about a week without use unless the app is installed).
	 */
	private async checkEviction(db: MirrorDb, userId: string) {
		try {
			const initialized = await db.meta.get('initialized');
			if (initialized || this.flags?.getItem(syncedFlag(userId)) !== '1') return;
			if (this.db !== db) return;
			this.flags?.removeItem(syncedFlag(userId));
			this.notice = 'evicted';
		} catch {
			// an unreadable mirror is repaired by the sync that follows
		}
	}

	private async markSynced(db: MirrorDb, userId: string) {
		await setMeta(db, 'initialized', true);
		this.flags?.setItem(syncedFlag(userId), '1');
		if (this.health.persisted !== true) await this.health.requestPersistence();
		await this.health.refreshEstimate();
	}
}
