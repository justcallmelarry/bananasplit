import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MirrorDb } from '../db/database.js';
import { PREFETCH_DOCUMENTS } from '../db/document-files.js';
import type { DocumentRow } from '../db/types.js';
import type { StoreContext } from './context.js';
import { DocumentFilesStore } from './document-files-store.js';
import { FakeRemote } from './test-support.js';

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
	const db = new MirrorDb(`document-store-${n++}`);
	dbs.push(db);
	const remote = new FakeRemote();
	const store = new DocumentFilesStore({
		db,
		remote,
		userId: 'u1',
		now: () => 1000
	} as unknown as StoreContext);
	return { db, remote, store };
}

const row = (id: string, created = '2026-04-01 10:00:00.000Z', group = 'g1'): DocumentRow => ({
	id,
	group,
	expense: 'e1',
	file: `${id}.png`,
	width: 1,
	height: 1,
	created,
	updated: created
});
const pic = (text = 'abc') => new Blob([text]);

describe('DocumentFilesStore', () => {
	it('keeps a picture that was shown, once, for a document the mirror knows', async () => {
		const { db, remote, store } = open();
		await db.documents.put(row('d1'));
		remote.files.set('d1|256x256', pic());

		await store.remember({ id: 'd1', file: 'd1.png' }, '256x256');
		await store.remember({ id: 'd1', file: 'd1.png' }, '256x256');

		expect(remote.calls.filter((c) => c.startsWith('loadDocumentFile'))).toHaveLength(1);
		expect(await db.document_files.get('d1|256x256')).toMatchObject({ group: 'g1', size: 3 });
	});

	it('keeps nothing for a document the mirror does not know or one that cannot be fetched', async () => {
		const { db, remote, store } = open();
		remote.files.set('new|original', pic());
		await store.remember({ id: 'new', file: 'new.png' });
		await db.documents.put(row('d1'));
		await store.remember({ id: 'd1', file: 'd1.png' });
		expect(await db.document_files.count()).toBe(0);
	});

	it('fetches thumbnails of the newest documents only, and not twice', async () => {
		const { db, remote, store } = open();
		const total = PREFETCH_DOCUMENTS + 5;
		const rows = Array.from({ length: total }, (_, i) =>
			row(`d${String(i).padStart(3, '0')}`, `2026-04-01 10:${String(i).padStart(2, '0')}:00.000Z`)
		);
		await db.documents.bulkPut(rows);
		for (const r of rows) remote.files.set(`${r.id}|256x256`, pic());

		await store.sync('g1', rows, true);
		expect(await db.document_files.count()).toBe(PREFETCH_DOCUMENTS);
		expect(await db.document_files.get('d000|256x256')).toBeUndefined();
		expect(
			await db.document_files.get(`d${String(total - 1).padStart(3, '0')}|256x256`)
		).toBeDefined();

		const before = remote.calls.length;
		await store.sync('g1', rows, true);
		expect(remote.calls.length).toBe(before);
	});

	it('stops at the first failure and tries again on the next sync', async () => {
		const { db, remote, store } = open();
		const rows = [row('a', '2026-04-01 10:02:00.000Z'), row('b', '2026-04-01 10:01:00.000Z')];
		await db.documents.bulkPut(rows);
		remote.files.set('b|256x256', pic());

		await store.sync('g1', rows, true);
		expect(await db.document_files.count()).toBe(0);

		remote.files.set('a|256x256', pic());
		await store.sync('g1', rows, true);
		expect(await db.document_files.count()).toBe(2);
	});

	it('forgets pictures of removed documents even offline, and fetches nothing offline', async () => {
		const { db, remote, store } = open();
		const rows = [row('a'), row('b')];
		await db.documents.bulkPut(rows);
		for (const r of rows) remote.files.set(`${r.id}|256x256`, pic());
		await store.sync('g1', rows, true);

		await store.sync('g1', [rows[0], row('c')], false);

		expect((await db.document_files.toArray()).map((r) => r.id)).toEqual(['a']);
		expect(remote.calls.filter((c) => c.endsWith('c|256x256'))).toEqual([]);
	});

	it('shows a kept picture, sharing one address and revoking it with the last viewer', async () => {
		const { db, remote, store } = open();
		await db.documents.put(row('d1'));
		remote.files.set('d1|256x256', pic());
		await store.remember({ id: 'd1', file: 'd1.png' }, '256x256');

		const first = await store.acquire({ id: 'd1' }, '256x256');
		const second = await store.acquire({ id: 'd1' });
		expect(first?.url).toBe('blob:1');
		expect(second?.url).toBe('blob:1');
		first?.release();
		expect(revoked).toEqual([]);
		second?.release();
		second?.release();
		expect(revoked).toEqual(['blob:1']);
		expect(await store.acquire({ id: 'other' })).toBeNull();
	});
});
