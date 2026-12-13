/**
 * What a stored document is, from its file name (bananasplit#142). PocketBase keeps the extension
 * and makes thumbnails only of pictures, so a PDF never gets a `?thumb=` request.
 */
export function isPdfFileName(file: string): boolean {
	return /\.pdf$/i.test(file);
}

/**
 * The name a stored file was uploaded with: PocketBase appends `_` and ten random characters
 * before the extension (`invoice_a1b2c3d4e5.pdf` is `invoice.pdf`).
 */
export function uploadedName(file: string): string {
	return file.replace(/_[a-z0-9]{10}(\.[^.]+)?$/i, '$1');
}
