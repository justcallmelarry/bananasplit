import { ClientResponseError, type RecordModel } from 'pocketbase';
import { fileToken } from '#lib/documents/file-token.js';
import { DocumentError, type PreparedImage } from '#lib/documents/prepare.js';
import { uploadProblemOf } from '#lib/documents/upload-problem.js';
import { isNetworkError } from '#lib/pb-errors.js';
import { pb } from '#lib/pocketbase.js';

/** Receipt photos (bananasplit#41). Uploading and viewing need a connection; `offline` means it was missing. */

const COLLECTION = 'expense_documents';

export type UploadedDocument = { id: string; file: string; width: number; height: number };

/** The person called the upload off. Not a failure, so nothing is reported. */
export class UploadCancelled extends Error {
	constructor() {
		super('Upload cancelled');
	}
}

export type UploadOptions = {
	/** Called with the share sent so far, between 0 and 1. */
	onProgress?: (fraction: number) => void;
	signal?: AbortSignal;
};

/**
 * `fetch` reports no upload progress, so a picture goes through `XMLHttpRequest`. Errors are the
 * SDK's own `ClientResponseError`, so the same helpers read them as for any other request.
 */
function post(form: FormData, options: UploadOptions): Promise<RecordModel> {
	return new Promise((resolve, reject) => {
		const url = `${pb.baseURL}/api/collections/${COLLECTION}/records`;
		const request = new XMLHttpRequest();
		const { signal } = options;
		const fail = (status: number, response: Record<string, unknown> = {}) =>
			reject(new ClientResponseError({ url, status, response }));

		if (signal?.aborted) return reject(new UploadCancelled());
		request.open('POST', url);
		if (pb.authStore.token) request.setRequestHeader('Authorization', pb.authStore.token);
		request.upload.onprogress = (event) => {
			if (event.lengthComputable && event.total > 0)
				options.onProgress?.(event.loaded / event.total);
		};
		request.onload = () => {
			let body: Record<string, unknown> = {};
			try {
				body = JSON.parse(request.responseText || '{}');
			} catch {
				body = {};
			}
			if (request.status >= 200 && request.status < 300) resolve(body as RecordModel);
			else fail(request.status, body);
		};
		request.onerror = () => fail(0);
		request.ontimeout = () => fail(0);
		request.onabort = () => reject(new UploadCancelled());
		signal?.addEventListener('abort', () => request.abort(), { once: true });
		request.send(form);
	});
}

/** Stores a picture unattached; the expense route attaches it when the expense is saved. */
export async function uploadDocument(
	groupId: string,
	image: PreparedImage,
	options: UploadOptions = {}
): Promise<UploadedDocument> {
	const body = new FormData();
	body.set('group', groupId);
	body.set('file', image.file);
	if (image.width && image.height) {
		body.set('width', String(image.width));
		body.set('height', String(image.height));
	}
	try {
		const record = await post(body, options);
		return {
			id: record.id,
			file: String(record.file),
			width: Number(record.width) || 0,
			height: Number(record.height) || 0
		};
	} catch (err) {
		if (err instanceof UploadCancelled) throw err;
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
