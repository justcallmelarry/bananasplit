/// <reference types="node" />
import { createServer, type Server } from 'node:http';
import { ClientResponseError } from 'pocketbase';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminClient, client, createUser, restartPocketBase } from './harness.js';

type Entry = { date: string; base: string; quote: string; rate: number };

const PAST = '2026-03-02';
const HOUR = 60 * 60 * 1000;
const utcToday = () => new Date().toISOString().slice(0, 10);

let upstream: Server;
const requested: string[] = [];

/** Frankfurter's v2 shape, with a base that picks a failure: ERR 500, NOP 404, BAD garbage, DRP hangs up. */
function answer(url: URL): { status: number; body?: unknown; drop?: boolean } {
	const date = url.searchParams.get('date') ?? '';
	const base = url.searchParams.get('base') ?? '';
	const quote = url.searchParams.get('quotes') ?? '';
	if (base === 'ERR') return { status: 500, body: { message: 'boom' } };
	if (base === 'NOP') return { status: 404, body: { message: 'not found' } };
	if (base === 'BAD') return { status: 200, body: { rates: 'nope' } };
	if (base === 'DRP') return { status: 0, drop: true };
	// A weekend or a future date answers with the closest earlier day, like the real service.
	const from = date > utcToday() ? utcToday() : date;
	return { status: 200, body: [{ date: from, base, quote, rate: 1.0834 } satisfies Entry] };
}

beforeAll(async () => {
	upstream = createServer((req, res) => {
		const url = new URL(req.url ?? '/', 'http://stub');
		requested.push(`${url.pathname}${url.search}`);
		const result = answer(url);
		if (result.drop) {
			req.socket.destroy();
			return;
		}
		res.writeHead(result.status, { 'content-type': 'application/json' });
		res.end(JSON.stringify(result.body));
	});
	await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
	const { port } = upstream.address() as { port: number };
	await restartPocketBase({ RATES_API_BASE_URL: `http://127.0.0.1:${port}` });
});

afterAll(() => new Promise<void>((resolve) => upstream.close(() => resolve())));

const asked = (since: number) => requested.length - since;

const rates = (
	user: { pb: ReturnType<typeof client> },
	query: Record<string, string>
): Promise<Entry[]> =>
	user.pb.send(`/api/bananasplit/rates?${new URLSearchParams(query)}`, { method: 'GET' });

async function failure(promise: Promise<unknown>) {
	try {
		await promise;
	} catch (err) {
		if (err instanceof ClientResponseError) return err;
		throw err;
	}
	throw new Error('expected the request to fail');
}

async function cacheRow(key: string) {
	const admin = await adminClient();
	return admin.collection('rate_cache').getFirstListItem(admin.filter('key = {:k}', { k: key }));
}

async function backdate(key: string, ms: number) {
	const admin = await adminClient();
	const row = await cacheRow(key);
	await admin.collection('rate_cache').update(row.id, { fetched_at: Date.now() - ms });
}

describe('GET /api/bananasplit/rates', () => {
	it('asks the provider in its v2 shape and passes the list through', async () => {
		const user = await createUser();
		const before = requested.length;
		const result = await rates(user, { date: PAST, base: 'SEK', quote: 'EUR' });
		expect(result).toEqual([{ date: PAST, base: 'SEK', quote: 'EUR', rate: 1.0834 }]);
		expect(requested.slice(before)).toEqual([`/v2/rates?date=${PAST}&base=SEK&quotes=EUR`]);
	});

	it('answers a past date from the cache however old the entry is', async () => {
		const user = await createUser();
		const query = { date: '2026-03-03', base: 'GBP', quote: 'EUR' };
		await rates(user, query);
		const before = requested.length;
		await backdate('2026-03-03|GBP|EUR', 400 * 24 * HOUR);
		expect(await rates(user, query)).toHaveLength(1);
		expect(asked(before)).toBe(0);
	});

	it('shares the cache between people', async () => {
		const [a, b] = [await createUser(), await createUser()];
		const query = { date: '2026-03-04', base: 'NOK', quote: 'EUR' };
		await rates(a, query);
		const before = requested.length;
		await rates(b, query);
		expect(asked(before)).toBe(0);
	});

	it('keeps today and the future for an hour, then asks again, and says which day the rate is from', async () => {
		const user = await createUser();
		const future = '2099-01-01';
		const query = { date: future, base: 'DKK', quote: 'EUR' };
		const [entry] = await rates(user, query);
		expect(entry.date).toBe(utcToday());

		let before = requested.length;
		await rates(user, query);
		expect(asked(before)).toBe(0);

		await backdate(`${future}|DKK|EUR`, 2 * HOUR);
		before = requested.length;
		await rates(user, query);
		expect(asked(before)).toBe(1);
	});

	it('answers an empty list when the provider has no rate, and asks again after an hour', async () => {
		const user = await createUser();
		const query = { date: PAST, base: 'NOP', quote: 'EUR' };
		expect(await rates(user, query)).toEqual([]);

		let before = requested.length;
		expect(await rates(user, query)).toEqual([]);
		expect(asked(before)).toBe(0);

		await backdate(`${PAST}|NOP|EUR`, 2 * HOUR);
		before = requested.length;
		await rates(user, query);
		expect(asked(before)).toBe(1);
	});

	it.each([
		['ERR', 'a provider error'],
		['BAD', 'an answer that is not a list of rates'],
		['DRP', 'a provider that hangs up']
	])('answers 502 for %s (%s) and does not cache it', async (base) => {
		const user = await createUser();
		const query = { date: PAST, base, quote: 'EUR' };
		const first = await failure(rates(user, query));
		expect(first.status).toBe(502);
		expect(first.response.data.rates.code).toBe('ratesUnavailable');

		const before = requested.length;
		expect((await failure(rates(user, query))).status).toBe(502);
		expect(asked(before)).toBe(1);
	});

	it('refuses bad parameters with field errors, before asking the provider', async () => {
		const user = await createUser();
		const before = requested.length;
		const codes = async (query: Record<string, string>) => {
			const err = await failure(rates(user, query));
			expect(err.status).toBe(400);
			return Object.fromEntries(
				Object.entries(err.response.data as Record<string, { code: string }>).map(([k, v]) => [
					k,
					v.code
				])
			);
		};
		expect(await codes({})).toEqual({
			date: 'invalidDate',
			base: 'currencyCode',
			quote: 'currencyCode'
		});
		expect(await codes({ date: '2026-02-30', base: 'SEK', quote: 'EUR' })).toEqual({
			date: 'invalidDate'
		});
		expect(await codes({ date: '1.1.2026', base: 'SEK', quote: 'EUR' })).toEqual({
			date: 'invalidDate'
		});
		expect(await codes({ date: PAST, base: 'sek', quote: 'EURO' })).toEqual({
			base: 'currencyCode',
			quote: 'currencyCode'
		});
		expect(await codes({ date: PAST, base: 'SEK&x=1', quote: 'EUR' })).toEqual({
			base: 'currencyCode'
		});
		expect(await codes({ date: PAST, base: 'EUR', quote: 'EUR' })).toEqual({
			quote: 'sameCurrency'
		});
		expect(asked(before)).toBe(0);
	});

	it('needs a signed-in account', async () => {
		const err = await failure(rates({ pb: client() }, { date: PAST, base: 'SEK', quote: 'EUR' }));
		expect(err.status).toBe(401);
	});
});

describe('the rate cache', () => {
	it('is closed to every client, even the member-only API', async () => {
		const user = await createUser();
		const err = await failure(user.pb.collection('rate_cache').getFullList());
		expect(err.status).toBe(403);
	});

	it('is pruned daily of entries nobody asked for in 90 days', async () => {
		const user = await createUser();
		await rates(user, { date: '2026-03-05', base: 'CHF', quote: 'EUR' });
		await rates(user, { date: '2026-03-05', base: 'CAD', quote: 'EUR' });
		await backdate('2026-03-05|CHF|EUR', 100 * 24 * HOUR);

		const admin = await adminClient();
		const crons = (await admin.send('/api/crons', { method: 'GET' })) as { id: string }[];
		expect(crons.map((cron) => cron.id)).toContain('pruneRateCache');
		await admin.send('/api/crons/pruneRateCache', { method: 'POST', requestKey: null });

		for (let attempt = 0; attempt < 50; attempt++) {
			const left = await admin
				.collection('rate_cache')
				.getFullList({ filter: admin.filter('key = {:k}', { k: '2026-03-05|CHF|EUR' }) });
			if (left.length === 0) break;
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		await expect(cacheRow('2026-03-05|CHF|EUR')).rejects.toBeInstanceOf(ClientResponseError);
		expect((await cacheRow('2026-03-05|CAD|EUR')).key).toBe('2026-03-05|CAD|EUR');
	});
});
