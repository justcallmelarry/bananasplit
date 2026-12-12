import { ClientResponseError } from 'pocketbase';
import type { RowProblem } from '#lib/import/spliit.js';
import { pb } from '#lib/pocketbase.js';

/**
 * Online-only, so this calls the custom route directly rather than going through `#lib/repo`.
 * What the server did, in counts; `skipped` lists at most the first 100 rows that were left out.
 */
export type ImportReport = {
	groupId: string;
	newGroup: boolean;
	participantsCreated: number;
	created: number;
	exists: number;
	deleted: number;
	recomputed: number;
	recurringIgnored: number;
	skipped: RowProblem[];
	skippedCount: number;
};

/** The import was refused because of its rows; nothing was written. */
export class ImportRowsError extends Error {
	constructor(
		readonly rows: RowProblem[],
		readonly rowCount: number
	) {
		super('Some expenses cannot be imported.');
	}
}

export type ImportRequest = {
	/** The export as it was read from the file. */
	data: unknown;
	/** The Spliit participant the signed-in user is, for a new group. */
	me?: string;
	/** An existing group to add to instead of making a new one. */
	groupId?: string;
	skipInvalid?: boolean;
};

/**
 * Imports a Spliit export (bananasplit#45). Failures are `ClientResponseError`s whose field errors
 * carry keys by path (read them with `pbFieldCodes`); an export with unusable rows is an
 * `ImportRowsError` instead.
 */
export async function importFromSpliit(request: ImportRequest): Promise<ImportReport> {
	try {
		return await pb.send<ImportReport>('/api/bananasplit/groups/import', {
			method: 'POST',
			body: request
		});
	} catch (err) {
		if (
			err instanceof ClientResponseError &&
			err.status === 400 &&
			Array.isArray(err.response.rows)
		) {
			throw new ImportRowsError(err.response.rows, Number(err.response.rowCount));
		}
		throw err;
	}
}
