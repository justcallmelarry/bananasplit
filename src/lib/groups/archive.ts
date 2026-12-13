import { m } from '../i18n/index.svelte.js';
import { errorStatus, isNetworkError, isRateLimited } from '../pb-errors.js';

/** A sentence for a failed archive or unarchive, from the HTTP status. */
export function archiveErrorMessage(err: unknown, fallback: string): string {
	if (isNetworkError(err)) return m('GroupArchive.errors.offline');
	if (isRateLimited(err)) return m('GroupArchive.errors.rateLimited');
	switch (errorStatus(err)) {
		case 403:
			return m('GroupArchive.errors.forbidden');
		case 404:
			return m('GroupArchive.errors.notFound');
		case 423:
			return m('GroupArchive.errors.deleting');
		default:
			return fallback;
	}
}

/** Whether any participant is owed or owes something, from the balance totals in minor units. */
export const hasUnsettled = (totals: readonly number[]) => totals.some((total) => total !== 0);
