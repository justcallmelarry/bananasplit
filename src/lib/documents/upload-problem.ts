import { errorStatus, pbFieldCodes } from '../pb-errors.js';

/** The ways the server turns a picture down. */
export type UploadRefusal = 'tooLarge' | 'uploadFailed' | 'groupLimit' | 'disabled';

/** What a refused upload (a 400 or 403 from `expense_documents`) means, for the person who picked the file. */
export function uploadProblemOf(err: unknown): UploadRefusal {
	const codes = pbFieldCodes(err);
	if (codes.file === 'groupLimit') return 'groupLimit';
	if (errorStatus(err) === 403) return 'disabled';
	if (codes.file === 'validation_file_size_limit') return 'tooLarge';
	return 'uploadFailed';
}
