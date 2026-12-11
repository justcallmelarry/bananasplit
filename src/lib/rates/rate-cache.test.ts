import 'fake-indexeddb/auto';
import { ClientResponseError } from 'pocketbase';
import { afterEach, describe, expect, it } from 'vitest';
import { MirrorDb } from '../db/database.js';
import { FakeRemote, networkError } from '../repo/test-support.js';
import {
	isFresh,
	localDate,
	lookupRate,
	RATE_CACHE_MAX,
	RATE_TTL_MS,
	rateKey,
	type RateQuery
} from './rate-cache.js';

const dbs: MirrorDb[] = [];
let n = 0;
const open = () => {
	const db = new MirrorDb(`rates-${n++}`);
	dbs.push(db);
	return db;
};
afterEach(async () => {
	for (const db of dbs.splice(0)) await db.delete();
});

const NOW = new Date(2026, 5, 10, 12, 0).getTime();
const past: RateQuery = { date: '2026-06-01', base: 'SEK', quote: 'EUR' };
const today: RateQuery = { date: '2026-06-10', base: 'SEK', quote: 'EUR' };
const entry = (q: RateQuery, rate = 0.09) => ({ ...q, rate });

function setup() {
	const db = open();
	const remote = new FakeRemote();
	remote.rates.set(rateKey(past), [entry(past)]);
	remote.rates.set(rateKey(today), [entry(today, 0.1)]);
	let now = NOW;
	const ask = (query: RateQuery, online = true) =>
		lookupRate(db, remote, query, { now: () => now, online });
	const calls = () => remote.calls.filter((c) => c.startsWith('loadRate')).length;
	return { db, remote, ask, calls, advance: (ms: number) => (now += ms) };
}

describe('rateKey and localDate', () => {
	it('keys a lookup by date, base and quote', () => {
		expect(rateKey(past)).toBe('2026-06-01|SEK|EUR');
	});

	it('reads today in the device time zone', () => {
		expect(localDate(new Date(2026, 0, 5, 23, 59).getTime())).toBe('2026-01-05');
	});
});

describe('lookupRate', () => {
	it('asks the server once and saves the answer under the key', async () => {
		const { db, ask, calls } = setup();
		expect(await ask(past)).toEqual({ status: 'found', entry: entry(past), source: 'live' });
		expect((await db.rate_cache.get('2026-06-01|SEK|EUR'))?.entries).toEqual([entry(past)]);
		expect(calls()).toBe(1);
	});

	it('never asks again about a past date, however long ago it was saved', async () => {
		const { ask, calls, advance } = setup();
		await ask(past);
		advance(400 * 24 * 60 * 60 * 1000);
		expect(await ask(past)).toMatchObject({ status: 'found', source: 'live' });
		expect(calls()).toBe(1);
	});

	it('trusts the rate of today for an hour, then asks again', async () => {
		const { ask, calls, advance } = setup();
		await ask(today);
		advance(RATE_TTL_MS - 1);
		await ask(today);
		expect(calls()).toBe(1);
		advance(2);
		await ask(today);
		expect(calls()).toBe(2);
	});

	it('also saves "no rate" for an hour', async () => {
		const { db, ask, calls, advance } = setup();
		const none = { date: '2026-06-02', base: 'XXX', quote: 'EUR' };
		expect(await ask(none)).toEqual({ status: 'none' });
		expect((await db.rate_cache.get(rateKey(none)))?.entries).toEqual([]);
		await ask(none);
		expect(calls()).toBe(1);
		advance(RATE_TTL_MS + 1);
		await ask(none);
		expect(calls()).toBe(2);
	});

	it('offline: gives a saved rate, marked cached when it may have moved on', async () => {
		const { ask, calls, advance } = setup();
		await ask(today);
		advance(3 * RATE_TTL_MS);
		expect(await ask(today, false)).toEqual({
			status: 'found',
			entry: entry(today, 0.1),
			source: 'cached'
		});
		expect(calls()).toBe(1);
	});

	it('offline: a rate that cannot change is not marked cached', async () => {
		const { ask, advance } = setup();
		await ask(past);
		advance(10 * RATE_TTL_MS);
		expect(await ask(past, false)).toMatchObject({ source: 'live' });
	});

	it('offline with nothing saved: unavailable, without asking', async () => {
		const { ask, calls } = setup();
		expect(await ask(past, false)).toEqual({ status: 'unavailable', reason: 'offline' });
		expect(calls()).toBe(0);
	});

	it('falls back to the saved rate when the server cannot be reached', async () => {
		const { remote, ask, advance } = setup();
		await ask(today);
		advance(2 * RATE_TTL_MS);
		remote.failures.set('loadRate', [networkError()]);
		expect(await ask(today)).toMatchObject({ status: 'found', source: 'cached' });
	});

	it('says why when there is nothing saved and the server fails', async () => {
		const { remote, ask } = setup();
		remote.failures.set('loadRate', [networkError()]);
		expect(await ask(past)).toEqual({ status: 'unavailable', reason: 'offline' });
		remote.failures.set('loadRate', [new ClientResponseError({ status: 502, response: {} })]);
		expect(await ask(today)).toEqual({ status: 'unavailable', reason: 'failed' });
	});

	it('does not save a failure', async () => {
		const { db, remote, ask } = setup();
		remote.failures.set('loadRate', [networkError()]);
		await ask(past);
		expect(await db.rate_cache.count()).toBe(0);
	});

	it('passes an aborted lookup on, for the form to ignore', async () => {
		const { remote, ask } = setup();
		const abort = new ClientResponseError({ status: 0, isAbort: true, response: {} });
		remote.failures.set('loadRate', [abort]);
		await expect(ask(past)).rejects.toBe(abort);
	});

	it('keeps the cache from growing without bound, dropping the oldest lookups', async () => {
		const { db, ask, advance } = setup();
		for (let i = 0; i <= RATE_CACHE_MAX; i++) {
			advance(1);
			await ask({ date: '2026-01-01', base: `B${String(i).padStart(3, '0')}`, quote: 'EUR' });
		}
		expect(await db.rate_cache.count()).toBeLessThan(RATE_CACHE_MAX);
		expect(await db.rate_cache.get('2026-01-01|B000|EUR')).toBeUndefined();
		expect(await db.rate_cache.get(`2026-01-01|B${RATE_CACHE_MAX}|EUR`)).toBeDefined();
	});
});

describe('isFresh', () => {
	it('is the past for a rate and an hour for everything else', () => {
		const row = (entries: unknown[], fetchedAt: number) =>
			({ key: '', entries, fetchedAt }) as never;
		expect(isFresh(row([entry(past)], 0), past, NOW)).toBe(true);
		expect(isFresh(row([], 0), past, NOW)).toBe(false);
		expect(isFresh(row([entry(today)], NOW - RATE_TTL_MS), today, NOW)).toBe(false);
		expect(isFresh(row([entry(today)], NOW - RATE_TTL_MS + 1), today, NOW)).toBe(true);
	});
});
