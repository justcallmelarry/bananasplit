import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClientResponseError } from 'pocketbase';
import { deleteOtherMirrors } from '../db/database.js';
import { pendingChanges } from '../pending-changes.svelte.js';
import { compareActivities } from './group-store.svelte.js';
import { syncedFlag, Repo } from './repo.svelte.js';
import type { GroupStream, RealtimeEvent, RealtimeSource } from './realtime.js';
import type { SyncSignals } from './sync-signals.js';
import {
	expenseRow,
	FakeRemote,
	formValues,
	MemoryFlags,
	networkError,
	until
} from './test-support.js';

let remote: FakeRemote;
let flags: MemoryFlags;
const repos: Repo[] = [];

function createRepo(extra: Partial<ConstructorParameters<typeof Repo>[0]> = {}) {
	const repo = new Repo({ remote, flags, ...extra });
	repos.push(repo);
	return repo;
}

beforeEach(() => {
	remote = new FakeRemote();
	flags = new MemoryFlags();
});

afterEach(async () => {
	for (const repo of repos.splice(0)) await repo.switchUser(null);
	await deleteOtherMirrors(null);
});

async function signedIn(repo = createRepo(), userId = 'u1') {
	const wiped = repo.switchUser(userId);
	await until(() => repo.groups.sync.lastSyncedAt !== null, 'first overview sync');
	await wiped;
	return repo;
}

describe('hydrate', () => {
	it('tells whether the mirror holds a group, straight from the database', async () => {
		const repo = await signedIn();
		expect(await repo.group('g1').isInMirror()).toBe(true);
		expect(await repo.group('nope').isInMirror()).toBe(false);
	});

	it('loads the overview into the mirror and exposes it reactively', async () => {
		const repo = await signedIn();
		await until(
			() =>
				repo.groups.ready &&
				repo.groups.groups.length === 1 &&
				repo.groups.participants.length === 2 &&
				repo.groups.categories.length === 2,
			'overview in the live query'
		);

		expect(repo.groups.groups.map((g) => g.id)).toEqual(['g1']);
		expect(repo.groups.participants).toHaveLength(2);
		expect(repo.groups.categories.map((c) => c.key)).toEqual(['a.one', 'b.two']);
		expect(repo.groups.ready).toBe(true);
	});

	it('loads a group with expenses, newest first, and balances from stored owed amounts', async () => {
		remote.groups
			.get('g1')!
			.expenses.push(expenseRow('e2', 'g1', 'bob', 1000, ['alice', 'bob'], '2026-05-01'));
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 2, 'group sync');

		expect(store.expenses.map((e) => e.id)).toEqual(['e2', 'e1']);
		expect(store.participants.map((p) => p.name)).toEqual(['alice', 'bob']);
		expect(store.group?.name).toBe('Group g1');
		expect(store.balances.alice).toEqual({ paid: 3000, paidFor: 2000, total: 1000 });
		expect(store.balances.bob).toEqual({ paid: 1000, paidFor: 2000, total: -1000 });
	});
});

describe('read-through when offline', () => {
	it('renders groups, expenses and balances from the mirror after a reload with no network', async () => {
		const first = await signedIn();
		const store = first.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');
		first.close();

		remote.online = false;
		remote.calls = [];
		const reloaded = createRepo();
		void reloaded.switchUser('u1');
		const reopened = reloaded.group('g1');
		await until(() => reloaded.groups.ready && reopened.ready, 'mirror read');

		expect(reloaded.groups.groups.map((g) => g.id)).toEqual(['g1']);
		expect(reloaded.groups.categories).toHaveLength(2);
		expect(reopened.expenses.map((e) => e.id)).toEqual(['e1']);
		expect(reopened.balances.alice).toEqual({ paid: 3000, paidFor: 1500, total: 1500 });
		await until(() => reopened.sync.status === 'offline', 'offline status');
	});

	it('keeps the data when a later refresh fails because the network is gone', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		remote.online = false;
		expect(await store.refresh()).toBe('offline');
		expect(store.sync.status).toBe('offline');
		expect(store.expenses).toHaveLength(1);
		expect(await repo.groups.refresh()).toBe('offline');
		expect(repo.groups.groups).toHaveLength(1);

		remote.online = true;
		expect(await store.refresh()).toBe('synced');
		expect(store.sync.status).toBe('idle');
	});

	it('reflects changes made through another store on the same mirror', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		remote.groups
			.get('g1')!
			.expenses.push(expenseRow('e9', 'g1', 'bob', 400, ['alice'], '2026-06-01'));
		await repo.refreshAll();
		await until(() => store.expenses[0]?.id === 'e9', 'live update');
	});
});

describe('writes through the outbox', () => {
	const reachable = () => ({
		canSync: () => true,
		online: () => remote.online,
		reachable: () => {},
		authRejected: () => {}
	});
	const taxi = () => formValues('Taxi', 'bob', 2000, ['alice', 'bob']);

	it('shows a change at once and sends it when the server is reachable', async () => {
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		remote.online = false;
		const created = await store.createExpense(taxi());
		await until(() => store.expenses.some((e) => e.id === created.id), 'optimistic row');
		expect(store.pendingMark(created.id)).toMatchObject({ type: 'create' });
		expect(store.unsyncedCount).toBe(1);
		expect(store.balances.alice.total).toBe(1500 - 1000);
		expect(remote.groups.get('g1')!.expenses).toHaveLength(1);
		expect(pendingChanges.count).toBe(1);

		remote.online = true;
		await repo.outbox!.kick();
		await until(() => store.unsyncedCount === 0, 'outbox drained');
		expect(store.pendingMark(created.id)).toBeUndefined();
		expect(remote.groups.get('g1')!.expenses.map((e) => e.title)).toContain('Taxi');
		expect(remote.creates(created.id)).toBe(1);
		expect(store.expenses).toHaveLength(2);
		expect(pendingChanges.count).toBe(0);
	});

	it('creates, updates and deletes expenses through to the server when online', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		const created = await store.createExpense(taxi());
		await repo.outbox!.kick();
		await until(() => store.unsyncedCount === 0, 'create sent');
		expect(remote.groups.get('g1')!.expenses.map((e) => e.id)).toContain(created.id);

		await store.updateExpense(created.id, formValues('Taxi 2', 'bob', 4000, ['alice', 'bob']));
		await repo.outbox!.kick();
		await until(() => store.unsyncedCount === 0, 'update sent');
		expect(store.expenses.find((e) => e.id === created.id)?.title).toBe('Taxi 2');
		expect(store.expenses.find((e) => e.id === created.id)?.rev).toBe(2);
		expect(store.balances.bob.paid).toBe(4000);

		await store.deleteExpense(created.id);
		await repo.outbox!.kick();
		await until(() => store.unsyncedCount === 0, 'delete sent');
		expect(store.expenses).toHaveLength(1);
		expect(store.balances.bob.paid).toBe(0);
	});

	it('sends nothing for an expense that was created and deleted while offline', async () => {
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');
		remote.online = false;

		const created = await store.createExpense(taxi());
		await store.updateExpense(created.id, formValues('Taxi 2', 'bob', 3000, ['alice']));
		await until(() => store.unsyncedCount === 1, 'edits collapsed into one create');
		await store.deleteExpense(created.id);
		await until(() => store.unsyncedCount === 0, 'create dropped');

		remote.online = true;
		await repo.outbox!.kick();
		expect(remote.calls.filter((c) => c.includes(created.id))).toHaveLength(0);
	});

	it('keeps queued changes across a reload and marks them pending', async () => {
		const first = await signedIn(createRepo({ signals: reachable() }));
		const store = first.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');
		remote.online = false;
		const created = await store.createExpense(taxi());
		await until(() => store.unsyncedCount === 1, 'queued');
		first.close();

		const second = createRepo({ signals: reachable() });
		void second.switchUser('u1');
		const again = second.group('g1');
		await until(() => again.expenses.some((e) => e.id === created.id), 'row after reload');
		expect(again.pendingMark(created.id)).toBeDefined();

		remote.online = true;
		await second.outbox!.kick();
		await until(() => again.unsyncedCount === 0, 'sent after reload');
		expect(remote.creates(created.id)).toBe(1);
	});

	it('turns a change somebody else got in before into a conflict the user resolves', async () => {
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		remote.online = false;
		await store.updateExpense('e1', formValues('Mine', 'alice', 5000, ['alice', 'bob']));
		remote.groups.get('g1')!.expenses = remote.groups
			.get('g1')!
			.expenses.map((e) => ({ ...e, title: 'Theirs', rev: 2 }));
		remote.online = true;
		await repo.outbox!.kick();

		await until(
			() =>
				repo.outbox!.items[0]?.state === 'conflict' && store.pendingMark('e1')?.conflict != null,
			'conflict'
		);
		expect(store.pendingMark('e1')?.conflict).toMatchObject({ kind: 'stale' });
		expect(store.expenses.find((e) => e.id === 'e1')?.title).toBe('Mine');

		await repo.outbox!.resolve(repo.outbox!.items[0].id, 'keep-mine');
		await until(() => store.unsyncedCount === 0, 'resent');
		expect(remote.groups.get('g1')!.expenses[0]).toMatchObject({ title: 'Mine', rev: 3 });
	});

	it('tells the user when a change cannot be stored, and stops when one can', async () => {
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		const original = IDBObjectStore.prototype.add;
		IDBObjectStore.prototype.add = () => {
			throw new DOMException('The disk is full', 'QuotaExceededError');
		};
		try {
			await expect(
				store.createExpense(formValues('Lost', 'alice', 1000, ['alice', 'bob']))
			).rejects.toBeDefined();
		} finally {
			IDBObjectStore.prototype.add = original;
		}
		expect(repo.health.warning).toBe('unsaved');
		expect(store.unsyncedCount).toBe(0);

		await store.createExpense(formValues('Kept', 'alice', 1000, ['alice', 'bob']));
		expect(repo.health.changesNotSaved).toBe(false);
	});

	it('dismisses the evicted notice', async () => {
		const repo = createRepo();
		repo.notice = 'evicted';
		repo.dismissNotice();
		expect(repo.notice).toBeNull();
	});

	it('discards a change on request and shows the server version again', async () => {
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');
		remote.online = false;
		await store.updateExpense('e1', formValues('Mine', 'alice', 5000, ['alice']));
		await until(() => store.expenses[0].title === 'Mine', 'optimistic edit');

		await repo.outbox!.discard(repo.outbox!.items[0].id);
		await until(() => store.expenses[0].title === 'Expense e1', 'reverted');
		expect(store.unsyncedCount).toBe(0);
	});

	it('picks up server-side extras (activity) once a group has been sent', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		remote.groups.get('g1')!.activities.push({
			id: 'a1',
			group: 'g1',
			user: 'u1',
			time: '2026-04-01 10:00:00.000Z',
			activity_type: 'CREATE_EXPENSE',
			participant: 'alice',
			actor_name: '',
			expense: 'x',
			series: '',
			data: 'Taxi'
		});
		await store.createExpense(taxi());
		await until(() => store.activities.length === 1, 'activity after refresh');
	});

	it('does not confirm a change it could not queue', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		const db = (repo as unknown as { db: { outbox: { add: () => Promise<never> } } }).db;
		db.outbox.add = () =>
			Promise.reject(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
		await expect(store.createExpense(taxi())).rejects.toThrow();
		expect(store.expenses).toHaveLength(1);
	});

	it('saves a favourite through the server and the mirror', async () => {
		const repo = await signedIn();
		await repo.groups.setFavorite('g1', true);
		await until(() => remote.prefs[0]?.favorite === true, 'favourite on the server');
		await until(() => repo.groups.prefs.some((p) => p.favorite), 'favourite in the mirror');
		expect(repo.groups.favoriteIds.has('g1')).toBe(true);

		await repo.groups.setFavorite('g1', false);
		await until(() => remote.prefs[0]?.favorite === false, 'unfavourite on the server');
		await until(() => !repo.groups.favoriteIds.has('g1'), 'unfavourite');
		expect(remote.prefs).toHaveLength(1);
	});

	it('shows a favourite chosen offline at once and sends it when the server is back', async () => {
		const repo = await signedIn();
		await until(() => repo.groups.ready && repo.groups.groups.length === 1, 'overview');

		remote.online = false;
		await repo.groups.setFavorite('g1', true);
		await until(() => repo.groups.favoriteIds.has('g1'), 'favourite shown offline');
		expect(repo.groups.cards[0].favorite).toBe(true);
		expect(remote.prefs).toHaveLength(0);

		remote.online = true;
		expect(await repo.groups.refresh()).toBe('synced');
		expect(remote.prefs.map((p) => [p.group, p.favorite])).toEqual([['g1', true]]);
		await until(() => repo.groups.prefs.some((p) => p.favorite), 'favourite confirmed');
		expect(repo.groups.favoriteIds.has('g1')).toBe(true);
		expect(await repo.groups.refresh()).toBe('synced');
		expect(repo.groups.favoriteIds.has('g1')).toBe(true);
	});

	it('keeps only the last of several favourite changes made offline', async () => {
		const repo = await signedIn();
		await until(() => repo.groups.ready && repo.groups.groups.length === 1, 'overview');

		remote.online = false;
		await repo.groups.setFavorite('g1', true);
		await repo.groups.setFavorite('g1', false);
		await repo.groups.setFavorite('g1', true);

		remote.online = true;
		await repo.groups.refresh();
		expect(remote.prefs.filter((p) => p.favorite)).toHaveLength(1);
		expect(remote.prefs).toHaveLength(1);
	});

	it('drops a favourite for a group the server refuses', async () => {
		const repo = await signedIn();
		await until(() => repo.groups.ready && repo.groups.groups.length === 1, 'overview');

		remote.failures.set('savePrefs', [new ClientResponseError({ status: 400, response: {} })]);
		await repo.groups.setFavorite('g1', true);
		await until(() => !repo.groups.favoriteIds.has('g1'), 'favourite dropped');
		expect(await repo.groups.refresh()).toBe('synced');
	});

	it('builds the groups list with the server’s last expense date', async () => {
		const repo = await signedIn();
		await until(() => repo.groups.cards.length === 1, 'cards');
		expect(repo.groups.cards[0]).toMatchObject({
			id: 'g1',
			participantCount: 2,
			lastExpenseDate: '2026-03-01',
			favorite: false,
			isOwner: true
		});
	});
});

describe('global balance', () => {
	const reachable = () => ({
		canSync: () => true,
		online: () => remote.online,
		reachable: () => {},
		authRejected: () => {}
	});

	it('starts from the server’s figure for a group that is not on the device, then follows the device', async () => {
		const repo = await signedIn(createRepo({ signals: reachable() }));
		await until(() => repo.groups.globalBalance.length === 1, 'balance from the overview');
		expect(repo.groups.globalBalance[0]).toMatchObject({ key: 'USD', total: 1500 });

		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');
		remote.online = false;
		await store.createExpense(formValues('Taxi', 'bob', 2000, ['alice', 'bob']));
		await until(
			() => repo.groups.globalBalance[0]?.total === 500,
			'balance with the waiting change'
		);
		expect(repo.groups.globalBalance[0].groups).toEqual([
			{ groupId: 'g1', name: 'Group g1', balance: 500 }
		]);
		expect(repo.groups.globalBalance[0].total).toBe(store.balances.alice.total);
	});

	it('is empty once everything is settled', async () => {
		remote.groups.get('g1')!.expenses = [];
		const repo = await signedIn();
		await until(() => repo.groups.cards.length === 1, 'cards');
		expect(repo.groups.globalBalance).toEqual([]);
	});
});

describe('revalidation', () => {
	it('removes a group the server no longer shows', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'group sync');

		remote.groups.delete('g1');
		await store.refresh();
		await until(() => store.group === undefined && store.expenses.length === 0, 'removal');
	});

	it('runs once more when a refresh is requested while one is running', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.sync.lastSyncedAt !== null, 'group sync');
		remote.calls = [];

		let release = () => {};
		remote.gate = new Promise((resolve) => (release = resolve));
		const first = store.refresh();
		await until(() => remote.calls.length === 1, 'first call');
		const second = store.refresh();
		const third = store.refresh();
		release();
		remote.gate = null;
		await Promise.all([first, second, third]);

		expect(remote.calls.filter((c) => c === 'pullChanges:g1')).toHaveLength(2);
	});

	it('skips when another tab holds the sync lock', async () => {
		const locks = {
			request: async (_n: string, _o: unknown, cb: (l: null) => unknown) => cb(null)
		};
		const repo = createRepo({ locks: locks as never });
		void repo.switchUser('u1');
		await until(() => repo.groups.sync.status === 'idle' && repo.groups.ready, 'start');

		expect(await repo.groups.refresh()).toBe('skipped');
		expect(remote.calls).toEqual([]);
	});
});

describe('user switch and sign-out', () => {
	it('wipes the previous user mirror and starts the next one empty', async () => {
		const repo = await signedIn();
		expect(await Dexie.getDatabaseNames()).toEqual(['bananasplit:u1']);
		expect(flags.getItem(syncedFlag('u1'))).toBe('1');

		remote.groups.clear();
		await repo.switchUser('u2');

		expect(await Dexie.getDatabaseNames()).not.toContain('bananasplit:u1');
		expect(flags.getItem(syncedFlag('u1'))).toBeNull();
		await until(() => repo.groups.sync.lastSyncedAt !== null, 'u2 sync');
		expect(repo.groups.groups).toEqual([]);
		expect(repo.currentUserId).toBe('u2');
	});

	it('deletes everything on sign-out', async () => {
		const repo = await signedIn();
		await repo.switchUser(null);
		expect(await Dexie.getDatabaseNames()).toEqual([]);
		expect(() => repo.groups).toThrow(/not open/);
	});

	it('removes leftover mirrors of other users on start', async () => {
		const stale = new Dexie('bananasplit:ghost');
		stale.version(1).stores({ t: 'id' });
		await stale.open();
		stale.close();

		await signedIn();
		expect(await Dexie.getDatabaseNames()).toEqual(['bananasplit:u1']);
	});
});

describe('storage health', () => {
	it('asks for persistent storage after the first successful sync', async () => {
		let asked = 0;
		const storage = {
			persisted: async () => false,
			persist: async () => (asked++, true),
			estimate: async () => ({ usage: 100, quota: 1000 })
		};
		const repo = await signedIn(createRepo({ storage }));
		await until(() => repo.health.persisted === true && repo.health.quota === 1000, 'health');

		expect(asked).toBe(1);
		expect(repo.health.nearQuota).toBe(false);
	});

	it('warns when most of the quota is used', async () => {
		const storage = {
			persisted: async () => true,
			persist: async () => true,
			estimate: async () => ({ usage: 850, quota: 1000 })
		};
		const repo = await signedIn(createRepo({ storage }));
		await until(() => repo.health.usage === 850, 'estimate');
		expect(repo.health.nearQuota).toBe(true);
	});

	it('detects an evicted mirror and starts a full resync', async () => {
		const first = await signedIn();
		await first.switchUser(null);
		flags.setItem(syncedFlag('u1'), '1');
		await deleteOtherMirrors(null);
		remote.calls = [];

		const repo = createRepo();
		void repo.switchUser('u1');
		await until(() => repo.notice === 'evicted', 'eviction notice');
		await until(() => repo.groups.sync.lastSyncedAt !== null, 'resync');

		expect(remote.calls).toContain('loadOverview');
		expect(repo.groups.groups).toHaveLength(1);
		expect(flags.getItem(syncedFlag('u1'))).toBe('1');
	});

	it('does not claim eviction on a first run', async () => {
		const repo = await signedIn();
		expect(repo.notice).toBeNull();
	});
});

describe('errors', () => {
	it('reports other failures as error and keeps the mirror', async () => {
		const repo = await signedIn();
		remote.loadOverview = async () => {
			throw new Error('boom');
		};
		expect(await repo.groups.refresh()).toBe('error');
		expect(repo.groups.sync.status).toBe('error');
		expect(repo.groups.groups).toHaveLength(1);
	});

	it('treats a network error as offline', async () => {
		const repo = await signedIn();
		remote.loadOverview = async () => {
			throw networkError();
		};
		expect(await repo.groups.refresh()).toBe('offline');
	});
});

describe('sync signals', () => {
	function signals(canSync: () => boolean = () => true) {
		const seen = { reachable: [] as boolean[], rejected: 0 };
		const value: SyncSignals = {
			canSync,
			reachable: (ok) => seen.reachable.push(ok),
			authRejected: () => seen.rejected++
		};
		return { seen, value };
	}

	it('reports a reachable server after a sync and an unreachable one after a network failure', async () => {
		const { seen, value } = signals();
		const repo = await signedIn(createRepo({ signals: value }));
		expect(seen.reachable.at(-1)).toBe(true);

		remote.loadOverview = async () => {
			throw networkError();
		};
		await repo.groups.refresh();
		expect(seen.reachable.at(-1)).toBe(false);
	});

	it('keeps the mirror and syncs nothing while the session cannot sync', async () => {
		let allowed = true;
		const { value } = signals(() => allowed);
		const repo = await signedIn(createRepo({ signals: value }));
		await until(() => repo.groups.groups.length === 1, 'overview in the live query');

		allowed = false;
		remote.groups.clear();
		const calls = remote.calls.length;
		expect(await repo.groups.refresh()).toBe('offline');
		expect(repo.groups.sync.status).toBe('offline');
		expect(remote.calls.length).toBe(calls);
		expect(repo.groups.groups).toHaveLength(1);
	});

	it('tells the app when the server rejects the session and keeps the mirror', async () => {
		const { seen, value } = signals();
		const repo = await signedIn(createRepo({ signals: value }));
		await until(() => repo.groups.groups.length === 1, 'overview in the live query');

		remote.loadOverview = async () => {
			throw new ClientResponseError({ status: 401, response: {} });
		};
		expect(await repo.groups.refresh()).toBe('offline');
		expect(seen.rejected).toBe(1);
		expect(repo.groups.groups).toHaveLength(1);
	});

	it('reports when anything last synced and whether something is syncing', async () => {
		const repo = await signedIn();
		expect(repo.lastSyncedAt).not.toBeNull();
		expect(repo.syncing).toBe(false);
	});
});

describe('sync locks', () => {
	it('lets different scopes of one tab sync at the same time', async () => {
		const held = new Set<string>();
		const locks = {
			request: async (name: string, _o: unknown, cb: (l: object | null) => unknown) => {
				if (held.has(name)) return cb(null);
				held.add(name);
				try {
					return await cb({});
				} finally {
					held.delete(name);
				}
			}
		};
		const repo = createRepo({ locks: locks as never });
		void repo.switchUser('u1');
		await until(() => repo.groups.sync.lastSyncedAt !== null, 'overview');

		const store = repo.group('g1');
		const outcomes = await Promise.all([repo.groups.refresh(), store.refresh()]);
		expect(outcomes).toEqual(['synced', 'synced']);
	});
});

describe('older activity entries', () => {
	const seed = (count: number) => {
		remote.groups.get('g1')!.activities = Array.from({ length: count }, (_, i) => ({
			id: `a${String(i).padStart(4, '0')}`,
			group: 'g1',
			user: 'u1',
			time: `2026-03-${String(1 + (i % 28)).padStart(2, '0')} 10:00:00.000Z`,
			activity_type: 'CREATE_EXPENSE' as const,
			participant: 'alice',
			actor_name: '',
			expense: '',
			series: '',
			data: `Entry ${i}`
		}));
	};
	const reachable = () => ({
		canSync: () => true,
		online: () => remote.online,
		reachable: () => {},
		authRejected: () => {}
	});

	async function opened(count: number) {
		seed(count);
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.activities.length > 0, 'activities');
		return store;
	}

	it('keeps only the newest 100 in the mirror and fetches the rest on demand, once each', async () => {
		const store = await opened(250);
		expect(store.activities).toHaveLength(100);
		expect(store.hasOlderActivities).toBe(true);

		await store.loadOlderActivities();
		expect(store.activities).toHaveLength(200);
		await store.loadOlderActivities();
		expect(store.activities).toHaveLength(250);
		expect(store.hasOlderActivities).toBe(false);

		const ids = store.activities.map((a) => a.id);
		expect(new Set(ids).size).toBe(250);
		const sorted = [...store.activities].sort((a, b) =>
			a.time === b.time ? (a.id < b.id ? 1 : -1) : a.time < b.time ? 1 : -1
		);
		expect(ids).toEqual(sorted.map((a) => a.id));
		expect(remote.calls.filter((c) => c.startsWith('loadActivitiesBefore'))).toHaveLength(2);

		await store.loadOlderActivities();
		expect(remote.calls.filter((c) => c.startsWith('loadActivitiesBefore'))).toHaveLength(2);
	});

	it("joins an expense's whole history to what the mirror holds, and keeps the mirror's offline", async () => {
		seed(250);
		const rows = remote.groups.get('g1')!.activities;
		for (const id of ['a0000', 'a0100', 'a0249']) rows.find((a) => a.id === id)!.expense = 'e1';
		const repo = await signedIn(createRepo({ signals: reachable() }));
		const store = repo.group('g1');
		await until(() => store.activities.length > 0, 'activities');
		const held = store.expenseActivities('e1').map((a) => a.id);
		expect(held.length).toBeLessThan(3);

		remote.online = false;
		await store.loadExpenseHistory('e1');
		expect(store.expenseActivities('e1').map((a) => a.id)).toEqual(held);

		remote.online = true;
		await store.loadExpenseHistory('e1');
		const all = store.expenseActivities('e1');
		expect(all.map((a) => a.id).sort()).toEqual(['a0000', 'a0100', 'a0249']);
		expect(all).toEqual([...all].sort(compareActivities));
	});

	it('does not look for older entries when everything is already in the mirror', async () => {
		const store = await opened(40);
		expect(store.hasOlderActivities).toBe(false);
		await store.loadOlderActivities();
		expect(remote.calls.some((c) => c.startsWith('loadActivitiesBefore'))).toBe(false);
	});

	it('pages by cursor, so entries that arrive meanwhile do not repeat or hide any', async () => {
		const store = await opened(150);
		remote.groups.get('g1')!.activities.push({
			id: 'zzzz',
			group: 'g1',
			user: 'u1',
			time: '2027-01-01 10:00:00.000Z',
			activity_type: 'CREATE_EXPENSE',
			participant: 'alice',
			actor_name: '',
			expense: '',
			series: '',
			data: 'New'
		});
		await store.loadOlderActivities();
		await store.refresh();
		await until(() => store.activities.some((a) => a.id === 'zzzz'), 'new entry');

		const ids = store.activities.map((a) => a.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toHaveLength(151);
	});

	it('says it needs a connection when offline, then continues when it is back', async () => {
		const store = await opened(250);
		remote.online = false;
		await store.loadOlderActivities();
		expect(store.olderStatus).toBe('offline');
		expect(store.activities).toHaveLength(100);
		expect(remote.calls.some((c) => c.startsWith('loadActivitiesBefore'))).toBe(false);

		remote.online = true;
		await store.loadOlderActivities();
		expect(store.olderStatus).toBe('idle');
		expect(store.activities).toHaveLength(200);
	});

	it('reports a failed or cut-off fetch so it can be retried', async () => {
		const store = await opened(250);
		remote.failures.set('loadActivitiesBefore', [networkError(), new Error('boom')]);
		await store.loadOlderActivities();
		expect(store.olderStatus).toBe('offline');
		await store.loadOlderActivities();
		expect(store.olderStatus).toBe('error');
		await store.loadOlderActivities();
		expect(store.olderStatus).toBe('idle');
		expect(store.activities).toHaveLength(200);
	});

	it('fetches every older page for the export and says the log is whole', async () => {
		const store = await opened(250);
		const { activities, complete } = await store.loadAllActivities();
		expect(complete).toBe(true);
		expect(activities).toHaveLength(250);
		expect(remote.calls.filter((c) => c.startsWith('loadActivitiesBefore'))).toHaveLength(2);

		await store.loadAllActivities();
		expect(remote.calls.filter((c) => c.startsWith('loadActivitiesBefore'))).toHaveLength(2);
	});

	it('does not fetch when the device already has the whole log', async () => {
		const store = await opened(40);
		expect(await store.loadAllActivities()).toMatchObject({ complete: true });
		expect(remote.calls.some((c) => c.startsWith('loadActivitiesBefore'))).toBe(false);
	});

	it('hands back what the device has, marked incomplete, when it is offline or the fetch fails', async () => {
		const store = await opened(250);
		remote.online = false;
		const offline = await store.loadAllActivities();
		expect(offline.complete).toBe(false);
		expect(offline.activities).toHaveLength(100);

		remote.online = true;
		remote.failures.set('loadActivitiesBefore', [new Error('boom')]);
		const failed = await store.loadAllActivities();
		expect(failed.complete).toBe(false);
		expect(failed.activities).toHaveLength(100);

		const retried = await store.loadAllActivities();
		expect(retried.complete).toBe(true);
		expect(retried.activities).toHaveLength(250);
	});
});

describe('live updates (bananasplit#44)', () => {
	class Stream implements RealtimeSource {
		streams = new Map<string, GroupStream>();
		watchGroup(groupId: string, stream: GroupStream) {
			this.streams.set(groupId, stream);
			return () => void this.streams.delete(groupId);
		}
	}

	it('knows an expense or log entry the mirror already holds, and nothing else', async () => {
		const repo = await signedIn();
		const store = repo.group('g1');
		await until(() => store.expenses.length === 1, 'expense mirrored');
		const mirrored = store.expenses[0];
		const event = (
			collection: RealtimeEvent['collection'],
			action: RealtimeEvent['action'],
			id: string,
			rev = 1
		) => ({ collection, action, record: { id, rev } }) as RealtimeEvent;

		expect(await store.isKnown(event('expenses', 'update', mirrored.id, mirrored.rev))).toBe(true);
		expect(await store.isKnown(event('expenses', 'update', mirrored.id, mirrored.rev + 1))).toBe(
			false
		);
		expect(await store.isKnown(event('expenses', 'create', 'unseen'))).toBe(false);
		expect(await store.isKnown(event('expenses', 'delete', 'unseen'))).toBe(true);
		expect(await store.isKnown(event('expenses', 'delete', mirrored.id))).toBe(false);
		expect(await store.isKnown(event('activities', 'create', 'unseen'))).toBe(false);
		expect(await store.isKnown(event('participants', 'update', 'alice'))).toBe(false);
	});

	it('pulls the watched group when told of a change, and lets go on signing out', async () => {
		const realtime = new Stream();
		const repo = await signedIn(createRepo({ realtime }));
		const stop = repo.watchGroup('g1');
		expect(repo.watching).toBe(1);
		await until(() => repo.group('g1').synced, 'group pulled');

		remote.calls.length = 0;
		realtime.streams.get('g1')!.onEvent({
			collection: 'participants',
			action: 'update',
			record: { id: 'alice' }
		});
		await until(() => remote.calls.some((c) => c.startsWith('pullChanges')), 'pull after event');

		stop();
		expect(repo.watching).toBe(0);
		expect(realtime.streams.size).toBe(0);

		repo.watchGroup('g1');
		await repo.switchUser(null);
		expect(realtime.streams.size).toBe(0);
	});

	it('does nothing without a realtime source', async () => {
		const repo = await signedIn();
		repo.watchGroup('g1')();
		expect(repo.watching).toBe(0);
	});
});
