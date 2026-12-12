import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { MirrorDb } from './database.js';
import {
	evictDocumentFiles,
	hasDocumentFile,
	ORIGINAL,
	pruneDocumentFiles,
	readDocumentFile,
	storedBytes,
	storeDocumentFile
} from './document-files.js';

const dbs: MirrorDb[] = [];
let n = 0;
const open = () => {
	const db = new MirrorDb(`document-files-${n++}`);
	dbs.push(db);
	return db;
};
afterEach(async () => {
	for (const db of dbs.splice(0)) await db.delete();
});

const blob = (size: number) => new Blob([new Uint8Array(size)]);
const put = (
	db: MirrorDb,
	id: string,
	variant: string,
	size: number,
	now: number,
	group = 'g1',
	max?: number
) => storeDocumentFile(db, { id, group, variant, blob: blob(size), now }, max);

describe('kept document pictures', () => {
	it('keeps a picture per document and variant', async () => {
		const db = open();
		expect(await put(db, 'd1', ORIGINAL, 10, 1)).toBe(true);
		expect(await put(db, 'd1', '256x256', 4, 2)).toBe(true);
		expect(await hasDocumentFile(db, 'd1', '256x256')).toBe(true);
		expect(await hasDocumentFile(db, 'd2', '256x256')).toBe(false);
		expect(await storedBytes(db)).toBe(14);
	});

	it('drops the least recently used pictures when over the cap', async () => {
		const db = open();
		await put(db, 'a', ORIGINAL, 40, 1, 'g1', 100);
		await put(db, 'b', ORIGINAL, 40, 2, 'g1', 100);
		await readDocumentFile(db, 'a', ORIGINAL, 3);
		await put(db, 'c', ORIGINAL, 40, 4, 'g1', 100);
		expect((await db.document_files.toArray()).map((r) => r.id).sort()).toEqual(['a', 'c']);
		expect(await storedBytes(db)).toBe(80);
	});

	it('does not keep a picture bigger than the whole allowance', async () => {
		const db = open();
		expect(await put(db, 'a', ORIGINAL, 200, 1, 'g1', 100)).toBe(false);
		expect(await put(db, 'e', ORIGINAL, 0, 1)).toBe(false);
		expect(await storedBytes(db)).toBe(0);
	});

	it('evicts down to the cap on its own', async () => {
		const db = open();
		await put(db, 'a', ORIGINAL, 50, 1);
		await put(db, 'b', ORIGINAL, 50, 2);
		await evictDocumentFiles(db, 60);
		expect((await db.document_files.toArray()).map((r) => r.id)).toEqual(['b']);
	});

	it('reads the variant asked for, else the biggest one kept, and counts it as used', async () => {
		const db = open();
		await put(db, 'd1', '256x256', 4, 1);
		expect((await readDocumentFile(db, 'd1', ORIGINAL, 9))?.variant).toBe('256x256');
		expect((await db.document_files.get('d1|256x256'))?.lastUsed).toBe(9);
		await put(db, 'd1', ORIGINAL, 10, 2);
		expect((await readDocumentFile(db, 'd1', ORIGINAL, 9))?.variant).toBe(ORIGINAL);
		expect((await readDocumentFile(db, 'd1', '256x256', 9))?.variant).toBe('256x256');
		expect(await readDocumentFile(db, 'other', ORIGINAL, 9)).toBeNull();
	});

	it("forgets the pictures of a group's documents the mirror no longer has", async () => {
		const db = open();
		await put(db, 'keep', ORIGINAL, 1, 1, 'g1');
		await put(db, 'gone', ORIGINAL, 1, 1, 'g1');
		await put(db, 'gone', '256x256', 1, 1, 'g1');
		await put(db, 'elsewhere', ORIGINAL, 1, 1, 'g2');
		await pruneDocumentFiles(db, 'g1', new Set(['keep']));
		expect((await db.document_files.toArray()).map((r) => r.id).sort()).toEqual([
			'elsewhere',
			'keep'
		]);
	});
});
