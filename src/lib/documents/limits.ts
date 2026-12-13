/** What `expense_documents` accepts (migrations/1796827000_expenses.js, 1798500000_document_pdfs.js). */
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export const DOCUMENT_IMAGE_TYPES = [
	'image/jpeg',
	'image/png',
	'image/webp',
	'image/gif',
	'image/heic',
	'image/heif'
] as const;

export const DOCUMENT_PDF_TYPE = 'application/pdf';

/** Photos are scaled down to this on their longest side before they are uploaded. */
export const DOCUMENT_MAX_EDGE = 2000;

/** A picture that already fits is uploaded as it is unless it is bigger than this. */
export const DOCUMENT_KEEP_BYTES = 2 * 1024 * 1024;

export const DOCUMENT_JPEG_QUALITY = 0.85;

/** The thumbnail size the app shows (a size the `file` field declares) and keeps for offline use. */
export const DOCUMENT_THUMB = '256x256';
