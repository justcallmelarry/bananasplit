import { m } from '../i18n/index.svelte.js';
import { errorStatus, isNetworkError, isRateLimited, pbFieldCodes } from '../pb-errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The deletion date as milliseconds, from a PocketBase date (`YYYY-MM-DD HH:MM:SS.mmmZ`). */
export const deletionTime = (deleteAt: string) => Date.parse(deleteAt.replace(' ', 'T'));

/** The date part, `YYYY-MM-DD` in UTC, as the group shell shows it. */
export const deletionDay = (deleteAt: string) => deleteAt.slice(0, 10);

/** Whether a group scheduled for `deleteAt` can still be restored at `now`. */
export const canRestore = (deleteAt: string, now = Date.now()) =>
	deleteAt !== '' && deletionTime(deleteAt) > now;

/** The day a deletion scheduled `now` falls on with `graceDays` of grace, `YYYY-MM-DD` in UTC. */
export const plannedDeletionDay = (graceDays: number, now = Date.now()) =>
	new Date(now + graceDays * DAY_MS).toISOString().slice(0, 10);

/** A sentence for a failed schedule or restore, from the server's code or the HTTP status. */
export function deletionErrorMessage(err: unknown, fallback: string): string {
	if (isNetworkError(err)) return m('GroupDeletion.errors.offline');
	if (isRateLimited(err)) return m('GroupDeletion.errors.rateLimited');
	if (Object.values(pbFieldCodes(err)).includes('expired'))
		return m('GroupDeletion.errors.expired');
	switch (errorStatus(err)) {
		case 403:
			return m('GroupDeletion.errors.forbidden');
		case 404:
			return m('GroupDeletion.errors.notFound');
		default:
			return fallback;
	}
}
