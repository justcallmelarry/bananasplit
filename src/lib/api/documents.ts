import { fileToken } from '#lib/documents/file-token.js';
import { DocumentError, type PreparedImage } from '#lib/documents/prepare.js';
import { uploadProblemOf } from '#lib/documents/upload-problem.js';
import { isNetworkError } from '#lib/pb-errors.js';
import { pb } from '#lib/pocketbase.js';

/** Receipt photos (bananasplit#41). Uploading and viewing need a connection; `offline` means it was missing. */

const COLLECTION = 'expense_documents';

export type UploadedDocument = { id: string; file: string; width: number; height: number };

/** Stores a picture unattached; the expense route attaches it when the expense is saved. */
export async function uploadDocument(
	groupId: string,
	image: PreparedImage
): Promise<UploadedDocument> {
	const body = new FormData();
	body.set('group', groupId);
	body.set('file', image.file);
	if (image.width && image.height) {
		body.set('width', String(image.width));
		body.set('height', String(image.height));
	}
	try {
		const record = await pb.collection(COLLECTION).create(body, { requestKey: null });
		return {
			id: record.id,
			file: String(record.file),
			width: Number(record.width) || 0,
			height: Number(record.height) || 0
		};
	} catch (err) {
		throw new DocumentError(isNetworkError(err) ? 'offline' : uploadProblemOf(err));
	}
}

/** A stored picture, or null when it is gone or not the caller's to see. */
export async function getDocument(id: string): Promise<UploadedDocument | null> {
	try {
		const record = await pb.collection(COLLECTION).getOne(id, { requestKey: null });
		return {
			id: record.id,
			file: String(record.file),
			width: Number(record.width) || 0,
			height: Number(record.height) || 0
		};
	} catch {
		return null;
	}
}

/** Removes an upload that was not attached; best effort, the hourly cleanup catches the rest. */
export async function deleteDocument(id: string): Promise<void> {
	await pb.collection(COLLECTION).delete(id, { requestKey: null });
}

/** The URL of a stored picture, signed with a file token. `thumb` is a size the field declares. */
export async function documentUrl(
	document: { id: string; file: string },
	options: { thumb?: string; refreshToken?: boolean } = {}
): Promise<string> {
	const token = await fileToken(options.refreshToken);
	return pb.files.getURL({ id: document.id, collectionName: COLLECTION }, document.file, {
		token,
		...(options.thumb ? { thumb: options.thumb } : {})
	});
}
