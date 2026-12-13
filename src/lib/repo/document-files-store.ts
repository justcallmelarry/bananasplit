import {
	hasDocumentFile,
	ORIGINAL,
	PREFETCH_DOCUMENTS,
	pruneDocumentFiles,
	readDocumentFile,
	storeDocumentFile
} from '../db/document-files.js';
import type { DocumentRow } from '../db/types.js';
import { isPdfFileName } from '../documents/kind.js';
import { DOCUMENT_THUMB } from '../documents/limits.js';
import type { StoreContext } from './context.js';

type Shown = { url: string; users: number };
type Doc = Pick<DocumentRow, 'id' | 'file'>;

/**
 * Pictures of synced documents kept on the device so receipts can still be looked at offline
 * (bananasplit#84). A picture is kept when it has been shown while online, and thumbnails of a
 * group's newest documents are fetched ahead. Everything is best effort and capped; a document
 * that is not kept just shows the placeholder offline.
 */
export class DocumentFilesStore {
	private readonly shown = new Map<string, Shown>();
	private readonly syncing = new Set<string>();
	private disposed = false;

	constructor(private readonly ctx: StoreContext) {}

	/**
	 * Keeps a picture that was just shown (`thumb` as the `img` asked for it, none for the
	 * original). Only documents the mirror knows are kept: a photo uploaded a moment ago and not yet
	 * saved with its expense is not.
	 */
	async remember(doc: Doc, thumb?: string): Promise<void> {
		const variant = thumb ?? ORIGINAL;
		const { db, remote, now } = this.ctx;
		try {
			if (!doc.file || (await hasDocumentFile(db, doc.id, variant))) return;
			const group = (await db.documents.get(doc.id))?.group;
			if (!group) return;
			const blob = await remote.loadDocumentFile(doc, thumb);
			if (this.disposed) return;
			await storeDocumentFile(db, { id: doc.id, group, variant, blob, now: now() });
		} catch {
			// nothing is lost: the picture is only not kept
		}
	}

	/**
	 * Called with the documents the mirror holds for a group once it is read: forgets the pictures
	 * of the ones that are gone and, online, fetches thumbnails of the newest that have none.
	 */
	async sync(groupId: string, documents: readonly DocumentRow[], online: boolean): Promise<void> {
		if (this.syncing.has(groupId)) return;
		this.syncing.add(groupId);
		try {
			const { db } = this.ctx;
			await pruneDocumentFiles(db, groupId, new Set(documents.map((d) => d.id)));
			if (!online) return;
			const newest = documents
				.filter((d) => d.file && !isPdfFileName(d.file))
				.sort((a, b) => b.created.localeCompare(a.created))
				.slice(0, PREFETCH_DOCUMENTS);
			for (const doc of newest) {
				if (this.disposed) return;
				if (await hasDocumentFile(db, doc.id, DOCUMENT_THUMB)) continue;
				const blob = await this.ctx.remote.loadDocumentFile(doc, DOCUMENT_THUMB);
				await storeDocumentFile(db, {
					id: doc.id,
					group: groupId,
					variant: DOCUMENT_THUMB,
					blob,
					now: this.ctx.now()
				});
			}
		} catch {
			// offline or refused: the next sync tries again
		} finally {
			this.syncing.delete(groupId);
		}
	}

	/**
	 * An address for showing a kept picture, or null when none is. Every successful call must be
	 * matched by one `release`; the address is revoked with the last one.
	 */
	async acquire(
		doc: Pick<DocumentRow, 'id'>,
		thumb?: string
	): Promise<{ url: string; release: () => void } | null> {
		const row = await readDocumentFile(this.ctx.db, doc.id, thumb ?? ORIGINAL, this.ctx.now());
		if (!row || this.disposed) return null;
		let entry = this.shown.get(row.key);
		if (!entry) {
			entry = { url: URL.createObjectURL(row.blob), users: 0 };
			this.shown.set(row.key, entry);
		}
		const held = entry;
		held.users++;
		let done = false;
		return {
			url: held.url,
			release: () => {
				if (done) return;
				done = true;
				if (--held.users > 0) return;
				URL.revokeObjectURL(held.url);
				if (this.shown.get(row.key) === held) this.shown.delete(row.key);
			}
		};
	}

	dispose() {
		this.disposed = true;
		for (const { url } of this.shown.values()) URL.revokeObjectURL(url);
		this.shown.clear();
	}
}
