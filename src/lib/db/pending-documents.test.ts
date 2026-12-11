import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DocumentError } from '../documents/prepare.js';
import type { ExpenseFormValues } from '../schemas.js';
import { MirrorDb } from './database.js';
import { enqueueOp, removeOp, resolveConflict, listOps, patchOp } from './outbox.js';
import {
	PENDING_DOCUMENTS_MAX_BYTES,
	PENDING_DOCUMENT_GRACE_MS,
	pendingBytes,
	releaseDocuments,
	stashDocument,
	sweepPendingDocuments
} from './pending-documents.js';
import type { NewOp } from '../outbox/types.js';

const dbs: MirrorDb[] = [];
let n = 0;
const open = () => {
	const db = new MirrorDb(`pending-${n++}`);
	dbs.push(db);
	return db;
};
afterEach(async () => {
	for (const db of dbs.splice(0)) await db.delete();
});

const image = (bytes: number, name = 'receipt.jpg') => ({
	file: new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' }),
	width: 40,
	height: 30
});

let opCount = 0;
const change = (
	type: NewOp['type'],
	expense: string,
	documents: string[] = [],
	group = 'g1'
): NewOp => ({
	opId: `o${++opCount}`,
	type,
	group,
	expense,
	payload:
		type === 'delete' ? null : ({ title: expense, documents } as unknown as ExpenseFormValues),
	baseRev: type === 'create' ? null : 1,
	title: expense,
	createdAt: opCount
});

const stored = async (db: MirrorDb) =>
	(await db.pending_documents.toArray()).map((r) => r.id).sort();

describe('stashDocument', () => {
	it('keeps the file, its size and the id the server will know it by', async () => {
		const db = open();
		const row = await stashDocument(db, {
			id: 'a'.repeat(15),
			group: 'g1',
			image: image(5),
			now: 7
		});
		expect(row).toMatchObject({
			id: 'a'.repeat(15),
			group: 'g1',
			name: 'receipt.jpg',
			type: 'image/jpeg',
			size: 5,
			width: 40,
			height: 30,
			created: 7,
			uploaded: false
		});
		expect((await db.pending_documents.get('a'.repeat(15)))?.blob.size).toBe(5);
	});

	it('refuses a picture that would take the waiting pictures over the cap', async () => {
		const db = open();
		await stashDocument(db, {
			id: 'a'.repeat(15),
			group: 'g1',
			image: image(PENDING_DOCUMENTS_MAX_BYTES - 10),
			now: 1
		});
		await expect(
			stashDocument(db, { id: 'b'.repeat(15), group: 'g1', image: image(11), now: 1 })
		).rejects.toMatchObject({ problem: 'pendingFull' });
		await expect(
			stashDocument(db, { id: 'b'.repeat(15), group: 'g1', image: image(10), now: 1 })
		).resolves.toBeDefined();
		expect(await pendingBytes(db)).toBe(PENDING_DOCUMENTS_MAX_BYTES);
	});

	it('reports a browser that is out of room', async () => {
		const db = open();
		const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
		db.pending_documents.put = () => Promise.reject(quota) as never;
		const attempt = stashDocument(db, { id: 'a'.repeat(15), group: 'g1', image: image(1), now: 1 });
		await expect(attempt).rejects.toBeInstanceOf(DocumentError);
		await expect(attempt).rejects.toMatchObject({ problem: 'storageFull' });
	});
});

describe('blobs are cleaned up with the changes that wanted them', () => {
	const stash = (db: MirrorDb, ...ids: string[]) =>
		Promise.all(ids.map((id) => stashDocument(db, { id, group: 'g1', image: image(1), now: 1 })));

	it('discarding a change drops its pictures, but not ones another change still lists', async () => {
		const db = open();
		await stash(db, 'a1', 'a2', 'shared');
		await enqueueOp(db, change('create', 'e1', ['a1', 'shared']));
		await enqueueOp(db, change('create', 'e2', ['a2', 'shared']));
		const [first, second] = await listOps(db);

		await removeOp(db, first.seq as number);
		expect(await stored(db)).toEqual(['a2', 'shared']);

		await removeOp(db, second.seq as number);
		expect(await stored(db)).toEqual([]);
	});

	it('editing a queued change to leave a picture out drops that picture', async () => {
		const db = open();
		await stash(db, 'a1', 'a2');
		await enqueueOp(db, change('create', 'e1', ['a1', 'a2']));
		await enqueueOp(db, change('update', 'e1', ['a2']));
		expect(await stored(db)).toEqual(['a2']);
	});

	it('cancelling a created expense drops its pictures', async () => {
		const db = open();
		await stash(db, 'a1');
		await enqueueOp(db, change('create', 'e1', ['a1']));
		await enqueueOp(db, change('delete', 'e1'));
		expect(await listOps(db)).toEqual([]);
		expect(await stored(db)).toEqual([]);
	});

	it('taking the server version of a conflict drops the pictures of the lost change', async () => {
		const db = open();
		await stash(db, 'a1');
		await enqueueOp(db, change('update', 'e1', ['a1']));
		const [queued] = await listOps(db);
		await patchOp(db, queued.seq as number, {
			status: 'conflict',
			conflict: { kind: 'deleted' }
		});
		await resolveConflict(db, queued.seq as number, { kind: 'take-theirs' });
		expect(await stored(db)).toEqual([]);
	});

	it('releases only pictures nothing lists', async () => {
		const db = open();
		await stash(db, 'a1', 'a2');
		await enqueueOp(db, change('create', 'e1', ['a1']));
		await releaseDocuments(db, ['a1', 'a2', 'unknown']);
		expect(await stored(db)).toEqual(['a1']);
	});
});

describe('sweepPendingDocuments', () => {
	it('drops old pictures no change lists, and keeps recent or listed ones', async () => {
		const db = open();
		const day = PENDING_DOCUMENT_GRACE_MS;
		for (const [id, created] of [
			['old', 0],
			['recent', 2 * day - 1],
			['listed', 0]
		] as const) {
			await stashDocument(db, { id, group: 'g1', image: image(1), now: created });
		}
		await enqueueOp(db, change('create', 'e1', ['listed']));

		await sweepPendingDocuments(db, 2 * day);
		expect(await stored(db)).toEqual(['listed', 'recent']);
	});
});
