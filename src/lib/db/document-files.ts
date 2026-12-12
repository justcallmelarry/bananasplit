import type { MirrorDb } from './database.js';
import type { DocumentFileRow } from './types.js';

/**
 * How much picture data of synced documents is kept on the device for offline viewing
 * (bananasplit#84). The least recently shown pictures go first when it is passed.
 */
export const DOCUMENT_FILES_MAX_BYTES = 100 * 1024 * 1024;

/** Thumbnails of this many of a group's newest documents are fetched ahead of being looked at. */
export const PREFETCH_DOCUMENTS = 40;

export const ORIGINAL = 'original';

export const fileKey = (id: string, variant: string) => `${id}|${variant}`;

export async function storedBytes(db: MirrorDb): Promise<number> {
	let total = 0;
	await db.document_files.each((row) => {
		total += row.size;
	});
	return total;
}

/** Drops the least recently used pictures until the rest fits in `max` bytes. */
export async function evictDocumentFiles(db: MirrorDb, max: number): Promise<void> {
	let total = await storedBytes(db);
	if (total <= max) return;
	const drop: string[] = [];
	await db.document_files
		.orderBy('lastUsed')
		.until(() => total <= max)
		.each((row) => {
			drop.push(row.key);
			total -= row.size;
		});
	await db.document_files.bulkDelete(drop);
}

export async function hasDocumentFile(db: MirrorDb, id: string, variant: string): Promise<boolean> {
	return (await db.document_files.get(fileKey(id, variant))) !== undefined;
}

/**
 * Keeps a picture, then makes room. A picture bigger than the whole allowance is not kept, and
 * a device with no room left simply keeps nothing: showing documents never depends on this.
 */
export async function storeDocumentFile(
	db: MirrorDb,
	input: { id: string; group: string; variant: string; blob: Blob; now: number },
	max = DOCUMENT_FILES_MAX_BYTES
): Promise<boolean> {
	const { id, group, variant, blob, now } = input;
	if (blob.size === 0 || blob.size > max) return false;
	const row: DocumentFileRow = {
		key: fileKey(id, variant),
		id,
		group,
		variant,
		blob,
		size: blob.size,
		lastUsed: now
	};
	try {
		await db.document_files.put(row);
		await evictDocumentFiles(db, max);
		return true;
	} catch {
		return false;
	}
}

/**
 * The stored picture for a document: the variant asked for, else any other kept one (a
 * thumbnail stands in for an original that was never opened). It counts as used.
 */
export async function readDocumentFile(
	db: MirrorDb,
	id: string,
	variant: string,
	now: number
): Promise<DocumentFileRow | null> {
	const rows = await db.document_files.where('id').equals(id).toArray();
	const row = rows.find((r) => r.variant === variant) ?? rows.sort((a, b) => b.size - a.size)[0];
	if (!row) return null;
	await db.document_files.update(row.key, { lastUsed: now }).catch(() => 0);
	return row;
}

/**
 * Forgets the pictures of a group's documents that the mirror no longer has (deleted, removed
 * from their expense, or the expense is gone). `live` is every document id the mirror holds for it.
 */
export async function pruneDocumentFiles(
	db: MirrorDb,
	group: string,
	live: ReadonlySet<string>
): Promise<void> {
	const gone = await db.document_files
		.where('group')
		.equals(group)
		.filter((row) => !live.has(row.id))
		.primaryKeys();
	await db.document_files.bulkDelete(gone);
}
