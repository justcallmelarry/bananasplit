import type { MirrorDb } from '../db/database.js';
import type { RateCacheRow, RateEntry } from '../db/types.js';
import type { RemoteSource } from '../repo/remote.js';
import { isNetworkError } from '../pb-errors.js';

/** How long the rate of today, a future date or "no rate" is trusted, like the server's cache. */
export const RATE_TTL_MS = 60 * 60 * 1000;

/** The cache keeps about this many lookups; the oldest go first. */
export const RATE_CACHE_MAX = 300;
const RATE_CACHE_KEEP = 200;

export type RateQuery = { date: string; base: string; quote: string };

/**
 * Where a rate came from. `live`: the server answered now, or the rate can no longer change (a
 * past date). `cached`: an earlier answer that may have moved on, used because the server could
 * not be asked. `manual`: typed by hand (set by the form, never by a lookup).
 */
export type RateSource = 'live' | 'cached' | 'manual';

export type RateLookup =
	| { status: 'found'; entry: RateEntry; source: Exclude<RateSource, 'manual'> }
	| { status: 'none' }
	/** Nothing saved for this date and no way to ask: the rate has to be typed. */
	| { status: 'unavailable'; reason: 'offline' | 'failed' };

export const rateKey = ({ date, base, quote }: RateQuery) => `${date}|${base}|${quote}`;

/** `YYYY-MM-DD` of `now` in the device's time zone, which is the date a person means by "today". */
export function localDate(now: number): string {
	const d = new Date(now);
	const two = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** A rate for a past date never changes, and neither does the provider's answer for it. */
export function isSettled(row: Pick<RateCacheRow, 'entries'>, query: RateQuery, now: number) {
	return row.entries.length > 0 && query.date < localDate(now);
}

export function isFresh(row: RateCacheRow, query: RateQuery, now: number) {
	return isSettled(row, query, now) || now - row.fetchedAt < RATE_TTL_MS;
}

async function remember(db: MirrorDb, row: RateCacheRow): Promise<void> {
	await db.rate_cache.put(row);
	const count = await db.rate_cache.count();
	if (count <= RATE_CACHE_MAX) return;
	const oldest = await db.rate_cache.orderBy('key').toArray();
	const drop = oldest
		.sort((a, b) => a.fetchedAt - b.fetchedAt)
		.slice(0, count - RATE_CACHE_KEEP)
		.map((r) => r.key);
	await db.rate_cache.bulkDelete(drop);
}

/**
 * The rate for a query: a saved answer while it can be trusted, otherwise the server's (which is
 * saved), and when the server cannot be reached the saved answer however old, marked `cached`.
 * Every answer the server gives is saved, an empty one too, so a date without a rate is not asked
 * about again for an hour. An aborted request rejects as it did (a newer lookup replaced it).
 */
export async function lookupRate(
	db: MirrorDb,
	remote: Pick<RemoteSource, 'loadRate'>,
	query: RateQuery,
	options: { now: () => number; online: boolean }
): Promise<RateLookup> {
	const key = rateKey(query);
	const saved = await db.rate_cache.get(key);
	const now = options.now();

	const answer = (row: RateCacheRow, source: 'live' | 'cached'): RateLookup =>
		row.entries[0] ? { status: 'found', entry: row.entries[0], source } : { status: 'none' };

	if (saved && isFresh(saved, query, now)) return answer(saved, 'live');
	if (!options.online) {
		return saved ? answer(saved, 'cached') : { status: 'unavailable', reason: 'offline' };
	}

	try {
		const entries = await remote.loadRate(query);
		const row = { key, entries, fetchedAt: options.now() };
		await remember(db, row);
		return answer(row, 'live');
	} catch (err) {
		if ((err as { isAbort?: boolean }).isAbort) throw err;
		if (saved) return answer(saved, 'cached');
		return { status: 'unavailable', reason: isNetworkError(err) ? 'offline' : 'failed' };
	}
}
