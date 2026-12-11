import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MirrorDb } from '../db/database.js';
import { FakeRemote } from './test-support.js';
import { PendingDocumentsStore } from './pending-documents-store.js';
import type { StoreContext } from './context.js';

const dbs: MirrorDb[] = [];
let n = 0;
let counter = 0;
const revoked: string[] = [];

beforeEach(() => {
	counter = 0;
	revoked.length = 0;
	vi.stubGlobal('URL', {
		...URL,
		createObjectURL: () => `blob:${++counter}`,
		revokeObjectURL: (url: string) => revoked.push(url)
	});
});
afterEach(async () => {
	vi.unstubAllGlobals();
	for (const db of dbs.splice(0)) await db.delete();
});

function open() {
	const db = new MirrorDb(`store-${n++}`);
	dbs.push(db);
	const store = new PendingDocumentsStore({
		db,
		remote: new FakeRemote(),
		userId: 'u1',
		now: () => 1000
	} as unknown as StoreContext);
	return { db, store };
}

const image = () => ({ file: new File(['abc'], 'r.jpg', { type: 'image/jpeg' }) });

describe('PendingDocumentsStore', () => {
	it('stashes a picture under a fresh record id', async () => {
		const { db, store } = open();
		const id = await store.stash('g1', image());
		expect(id).toMatch(/^[a-z0-9]{15}$/);
		expect(await db.pending_documents.get(id)).toMatchObject({ group: 'g1', created: 1000 });
	});

	it('shares one address between viewers and revokes it with the last', async () => {
		const { store } = open();
		const id = await store.stash('g1', image());
		const first = (await store.acquire(id))!;
		const second = (await store.acquire(id))!;
		expect(second.url).toBe(first.url);
		first.release();
		first.release();
		expect(revoked).toEqual([]);
		second.release();
		expect(revoked).toEqual([first.url]);
	});

	it('has nothing to show for a picture that is not waiting', async () => {
		const { store } = open();
		expect(await store.acquire('nothing')).toBeNull();
	});

	it('revokes what is still shown when it is closed', async () => {
		const { store } = open();
		const held = (await store.acquire(await store.stash('g1', image())))!;
		store.dispose();
		expect(revoked).toEqual([held.url]);
	});

	it('releases a picture nothing queued lists', async () => {
		const { db, store } = open();
		const id = await store.stash('g1', image());
		await store.release([id]);
		expect(await db.pending_documents.count()).toBe(0);
	});
});
