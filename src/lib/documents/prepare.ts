import {
	DOCUMENT_JPEG_QUALITY,
	DOCUMENT_KEEP_BYTES,
	DOCUMENT_MAX_BYTES,
	DOCUMENT_IMAGE_TYPES,
	DOCUMENT_MAX_EDGE,
	DOCUMENT_PDF_TYPE
} from './limits.js';

export type DocumentProblem =
	| 'notImage'
	/** Neither a picture nor a PDF. */
	| 'notSupported'
	| 'tooLarge'
	| 'uploadFailed'
	| 'groupLimit'
	| 'disabled'
	/** No connection, so the picture can only wait on this device. */
	| 'offline'
	/** The queue of pictures waiting on this device has reached its size limit. */
	| 'pendingFull'
	/** The browser has no room left for the picture. */
	| 'storageFull';

export class DocumentError extends Error {
	constructor(readonly problem: DocumentProblem) {
		super(problem);
	}
}

export type PreparedImage = {
	file: File;
	/** Unknown for formats the browser cannot decode (HEIC outside Safari). */
	width?: number;
	height?: number;
};

const EXTENSION_TYPES: Record<string, string> = {
	heic: 'image/heic',
	heif: 'image/heif',
	pdf: DOCUMENT_PDF_TYPE
};

/** Some browsers report no type for HEIC files, so the extension decides then. */
export function mimeTypeOf(file: Pick<File, 'name' | 'type'>): string {
	if (file.type) return file.type.toLowerCase();
	const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
	return EXTENSION_TYPES[extension] ?? '';
}

export function isPdf(file: Pick<File, 'name' | 'type'>): boolean {
	return mimeTypeOf(file) === DOCUMENT_PDF_TYPE;
}

export function isSupportedImage(file: Pick<File, 'name' | 'type'>): boolean {
	return (DOCUMENT_IMAGE_TYPES as readonly string[]).includes(mimeTypeOf(file));
}

/** The size that fits `max` on its longest side, keeping the proportions. */
export function fitWithin(
	width: number,
	height: number,
	max: number
): { width: number; height: number } {
	const longest = Math.max(width, height);
	if (longest <= max) return { width, height };
	const scale = max / longest;
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale))
	};
}

export function jpegName(name: string): string {
	const dot = name.lastIndexOf('.');
	const base = (dot > 0 ? name.slice(0, dot) : name) || 'photo';
	return `${base}.jpg`;
}

async function decode(file: File): Promise<ImageBitmap | null> {
	try {
		return await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		return null;
	}
}

function toJpeg(bitmap: ImageBitmap, width: number, height: number): Promise<Blob | null> {
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) return Promise.resolve(null);
	// JPEG has no transparency; a transparent screenshot would turn black.
	context.fillStyle = 'white';
	context.fillRect(0, 0, width, height);
	context.imageSmoothingQuality = 'high';
	context.drawImage(bitmap, 0, 0, width, height);
	return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', DOCUMENT_JPEG_QUALITY));
}

/**
 * Checks a picked file and scales a big photo down (bananasplit#41). The bitmap is decoded with
 * its EXIF orientation applied, and the re-encoded JPEG carries no EXIF, so it is upright and
 * holds no location. Small files and GIFs that already fit go up untouched.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
	if (!isSupportedImage(file)) throw new DocumentError('notImage');

	const bitmap = await decode(file);
	if (!bitmap) {
		if (file.size > DOCUMENT_MAX_BYTES) throw new DocumentError('tooLarge');
		return { file };
	}

	try {
		const { width, height } = bitmap;
		const target = fitWithin(width, height, DOCUMENT_MAX_EDGE);
		const resized = target.width !== width || target.height !== height;
		const keepable =
			file.size <= DOCUMENT_MAX_BYTES &&
			(mimeTypeOf(file) === 'image/gif' || file.size <= DOCUMENT_KEEP_BYTES);
		if (!resized && keepable) return { file, width, height };

		const blob = await toJpeg(bitmap, target.width, target.height);
		if (!blob) {
			if (!resized && keepable) return { file, width, height };
			throw new DocumentError('uploadFailed');
		}
		if (!resized && file.size <= DOCUMENT_MAX_BYTES && blob.size >= file.size) {
			return { file, width, height };
		}
		if (blob.size > DOCUMENT_MAX_BYTES) throw new DocumentError('tooLarge');
		return {
			file: new File([blob], jpegName(file.name), { type: 'image/jpeg' }),
			width: target.width,
			height: target.height
		};
	} finally {
		bitmap.close();
	}
}

/**
 * Checks a file picked for an expense (bananasplit#142): a PDF goes up as it is, a picture through
 * `prepareImage`.
 */
export async function prepareDocument(file: File): Promise<PreparedImage> {
	if (isPdf(file)) {
		if (file.size > DOCUMENT_MAX_BYTES) throw new DocumentError('tooLarge');
		return { file: file.type ? file : new File([file], file.name, { type: DOCUMENT_PDF_TYPE }) };
	}
	if (!isSupportedImage(file)) throw new DocumentError('notSupported');
	return prepareImage(file);
}
