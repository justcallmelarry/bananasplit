import { fileToken } from '#lib/documents/file-token.js';
import { DocumentError, type PreparedImage } from '#lib/documents/prepare.js';
import { errorStatus, pbFieldCodes } from '#lib/pb-errors.js';
import { pb } from '#lib/pocketbase.js';

/** Receipt photos (bananasplit#41). Uploading and viewing need a connection. */

const COLLECTION = 'expense_documents';

export type UploadedDocument = { id: string; file: string; width: number; height: number };

function uploadProblem(err: unknown): DocumentError {
	if (pbFieldCodes(err).file === 'groupLimit') return new DocumentError('groupLimit');
	if (errorStatus(err) === 403) return new DocumentError('disabled');
	if (pbFieldCodes(err).file === 'validation_file_size_limit') return new DocumentError('tooLarge');
	return new DocumentError('uploadFailed');
}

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
		throw uploadProblem(err);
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
