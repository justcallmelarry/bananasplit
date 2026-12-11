import { DocumentError, type PreparedImage } from '../documents/prepare.js';
import type { MirrorDb } from './database.js';
import type { PendingDocumentRow } from './types.js';

/** How much picture data may wait on this device for the server (bananasplit#60). */
export const PENDING_DOCUMENTS_MAX_BYTES = 50 * 1024 * 1024;

/** A picture nobody queued an expense for is dropped after this, in case its form was abandoned. */
export const PENDING_DOCUMENT_GRACE_MS = 24 * 60 * 60 * 1000;

export async function pendingBytes(db: MirrorDb): Promise<number> {
	let total = 0;
	await db.pending_documents.each((row) => {
		total += row.size;
	});
	return total;
}

const isQuotaError = (err: unknown) =>
	typeof err === 'object' &&
	err !== null &&
	(err as { name?: string }).name === 'QuotaExceededError';

/**
 * Keeps a picked picture on this device under the record id it will have on the server. Refuses
 * when the waiting pictures would pass `PENDING_DOCUMENTS_MAX_BYTES`, or the browser has no room.
 */
export async function stashDocument(
	db: MirrorDb,
	input: { id: string; group: string; image: PreparedImage; now: number }
): Promise<PendingDocumentRow> {
	const { id, group, image, now } = input;
	if ((await pendingBytes(db)) + image.file.size > PENDING_DOCUMENTS_MAX_BYTES) {
		throw new DocumentError('pendingFull');
	}
	const row: PendingDocumentRow = {
		id,
		group,
		name: image.file.name,
		type: image.file.type,
		size: image.file.size,
		width: image.width ?? 0,
		height: image.height ?? 0,
		blob: image.file,
		created: now,
		uploaded: false
	};
	try {
		await db.pending_documents.put(row);
	} catch (err) {
		throw new DocumentError(isQuotaError(err) ? 'storageFull' : 'uploadFailed');
	}
	return row;
}

async function referencedIds(db: MirrorDb): Promise<Set<string>> {
	const ids = new Set<string>();
	await db.outbox.each((op) => {
		for (const id of op.payload?.documents ?? []) ids.add(id);
	});
	return ids;
}

/**
 * Drops the waiting pictures among `ids` that no queued change lists any more: the change was
 * sent, discarded, or edited to leave them out. Runs inside the caller's transaction when there
 * is one, so the queue and the blobs change together.
 */
export function releaseDocuments(db: MirrorDb, ids: Iterable<string>): Promise<void> {
	const candidates = [...new Set(ids)];
	if (candidates.length === 0) return Promise.resolve();
	return db.transaction('rw', [db.outbox, db.pending_documents], async () => {
		const referenced = await referencedIds(db);
		await db.pending_documents.bulkDelete(candidates.filter((id) => !referenced.has(id)));
	});
}

/** The safety net for pictures whose form was closed without saving. */
export function sweepPendingDocuments(db: MirrorDb, now: number): Promise<void> {
	return db.transaction('rw', [db.outbox, db.pending_documents], async () => {
		const referenced = await referencedIds(db);
		const stale = await db.pending_documents
			.filter((row) => !referenced.has(row.id) && row.created < now - PENDING_DOCUMENT_GRACE_MS)
			.primaryKeys();
		await db.pending_documents.bulkDelete(stale);
	});
}

export async function markUploaded(db: MirrorDb, id: string): Promise<void> {
	await db.pending_documents.update(id, { uploaded: true });
}
