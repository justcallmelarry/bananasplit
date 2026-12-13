import { documentUrl } from '#lib/api/documents.js';
import { connectivity } from '#lib/connectivity/connectivity.svelte.js';
import { repo } from '#lib/repo/index.js';

/** A tab gets this long to load a file from a device copy before its address is revoked. */
const RELEASE_AFTER_MS = 60_000;

type Held = { url: string; release: () => void };

function holdBriefly(copy: Held): string {
	setTimeout(copy.release, RELEASE_AFTER_MS);
	return copy.url;
}

async function addressOf(doc: { id: string; file: string }): Promise<string | null> {
	if (!doc.file) {
		const copy = await repo.pendingDocuments?.acquire(doc.id);
		return copy ? holdBriefly(copy) : null;
	}
	if (connectivity.online) {
		try {
			const url = await documentUrl(doc);
			void repo.documentFiles?.remember(doc);
			return url;
		} catch {
			// fall back to a copy kept on the device
		}
	}
	const copy = await repo.documentFiles?.acquire(doc);
	return copy ? holdBriefly(copy) : null;
}

/**
 * Opens a stored file (a PDF) in a new tab, bananasplit#142. The tab is opened before anything is
 * awaited, or a pop-up blocker would refuse it. A file still waiting on this device, or one opened
 * before and kept, opens offline too. Returns false when it could not be opened.
 */
export async function openDocument(doc: { id: string; file: string }): Promise<boolean> {
	const tab = window.open('', '_blank');
	if (!tab) return false;
	const url = await addressOf(doc).catch(() => null);
	if (!url) {
		tab.close();
		return false;
	}
	tab.opener = null;
	tab.location.href = url;
	return true;
}
