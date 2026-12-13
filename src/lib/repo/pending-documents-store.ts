import { releaseDocuments, stashDocument, sweepPendingDocuments } from '../db/pending-documents.js';
import type { PreparedImage } from '../documents/prepare.js';
import { newRecordId } from '../records.js';
import type { StoreContext } from './context.js';

type Shown = { url: string; users: number };

/**
 * The receipt photos picked while the server could not be reached (bananasplit#60): kept in the
 * mirror's database, listed by the queued expense like any stored document, and sent before it.
 */
export class PendingDocumentsStore {
	private readonly shown = new Map<string, Shown>();

	constructor(private readonly ctx: StoreContext) {}

	/** Keeps the picture on this device; the returned id is the one the expense lists for it. */
	async stash(groupId: string, image: PreparedImage): Promise<string> {
		const id = newRecordId();
		await stashDocument(this.ctx.db, { id, group: groupId, image, now: this.ctx.now() });
		return id;
	}

	/** Forgets pictures no queued change needs any more. */
	release(ids: Iterable<string>): Promise<void> {
		return releaseDocuments(this.ctx.db, ids);
	}

	/** Drops pictures whose form was closed without saving; run when the app opens. */
	sweep(): Promise<void> {
		return sweepPendingDocuments(this.ctx.db, this.ctx.now());
	}

	/** The name and type of a file waiting under `id`, so a PDF is shown as one. */
	async info(id: string): Promise<{ name: string; type: string } | null> {
		const row = await this.ctx.db.pending_documents.get(id);
		return row ? { name: row.name, type: row.type } : null;
	}

	/**
	 * An address for showing a waiting picture, or null when none is waiting under `id`. Every
	 * successful call must be matched by one `release`; the address is revoked with the last one.
	 */
	async acquire(id: string): Promise<{ url: string; release: () => void } | null> {
		let entry = this.shown.get(id);
		if (!entry) {
			const row = await this.ctx.db.pending_documents.get(id);
			if (!row) return null;
			entry = this.shown.get(id) ?? { url: URL.createObjectURL(row.blob), users: 0 };
			this.shown.set(id, entry);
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
				if (this.shown.get(id) === held) this.shown.delete(id);
			}
		};
	}

	dispose() {
		for (const { url } of this.shown.values()) URL.revokeObjectURL(url);
		this.shown.clear();
	}
}
