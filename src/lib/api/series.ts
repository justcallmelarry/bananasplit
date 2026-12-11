import { pb } from '#lib/pocketbase.js';
import type { SeriesRow } from '#lib/db/types.js';

/**
 * Online-only changes to a recurring series (bananasplit#39, #57). They change the schedule the
 * server's cron job follows, so there is no offline queue for them. Each answers with the series
 * record; failures are `ClientResponseError`s, read with `seriesErrorMessage`
 * (`#lib/groups/recurring-list.ts`). Repeating a request that already holds is harmless.
 */

const url = (groupId: string, seriesId: string, action: string) =>
	`/api/bananasplit/groups/${encodeURIComponent(groupId)}/series/${encodeURIComponent(seriesId)}/${action}`;

export const pauseSeries = (groupId: string, seriesId: string) =>
	pb.send<SeriesRow>(url(groupId, seriesId, 'pause'), { method: 'POST', body: {} });

/** `skipMissed`: first occurrence on or after today, nothing back-filled; false catches up. */
export const resumeSeries = (groupId: string, seriesId: string, skipMissed: boolean) =>
	pb.send<SeriesRow>(url(groupId, seriesId, 'resume'), { method: 'POST', body: { skipMissed } });

export const stopSeries = (groupId: string, seriesId: string) =>
	pb.send<SeriesRow>(url(groupId, seriesId, 'stop'), { method: 'POST', body: {} });
