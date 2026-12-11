/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Exchange rates for the expense form (bananasplit#40): a proxy to Frankfurter v2 with a cache, so
// browsers never call a third party and the provider can change in one place. Contract:
// docs/api.md.

const { getEnv } = require(`${__hooks}/lib/env.js`);
const { fieldErrors, requireVerified } = require(`${__hooks}/lib/http.js`);

const DEFAULT_BASE_URL = 'https://api.frankfurter.dev';
const UPSTREAM_TIMEOUT_SECONDS = 5;
/** What may change: today's and future dates, and answers with no rate. */
const VOLATILE_TTL_MS = 60 * 60 * 1000;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CODE_PATTERN = /^[A-Z]{3}$/;

function baseUrl() {
	return (getEnv('RATES_API_BASE_URL') || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

function isCalendarDate(text) {
	if (!DATE_PATTERN.test(text)) return false;
	const [year, month, day] = text.split('-').map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
	);
}

function utcToday(now) {
	return new Date(now).toISOString().slice(0, 10);
}

/** The query as `{ date, base, quote }`, or a 400 naming the fields that are wrong. */
function parseQuery(e) {
	const date = e.request.url.query().get('date') || '';
	const base = e.request.url.query().get('base') || '';
	const quote = e.request.url.query().get('quote') || '';
	const errors = {};
	if (!isCalendarDate(date)) errors.date = 'invalidDate';
	if (!CODE_PATTERN.test(base)) errors.base = 'currencyCode';
	if (!CODE_PATTERN.test(quote)) errors.quote = 'currencyCode';
	if (!errors.base && !errors.quote && base === quote) errors.quote = 'sameCurrency';
	if (Object.keys(errors).length) throw fieldErrors(errors);
	return { date, base, quote };
}

function isRateEntry(entry) {
	return (
		entry !== null &&
		typeof entry === 'object' &&
		typeof entry.date === 'string' &&
		typeof entry.base === 'string' &&
		typeof entry.quote === 'string' &&
		typeof entry.rate === 'number' &&
		entry.rate > 0
	);
}

/**
 * Asks the provider. An unknown currency or date is its 404 and means no rate (an empty list);
 * anything else that is not a list of rates is a failure.
 */
function fetchUpstream({ date, base, quote }) {
	const url =
		`${baseUrl()}/v2/rates?date=${encodeURIComponent(date)}` +
		`&base=${encodeURIComponent(base)}&quotes=${encodeURIComponent(quote)}`;
	let response;
	try {
		response = $http.send({
			url,
			method: 'GET',
			headers: { accept: 'application/json' },
			timeout: UPSTREAM_TIMEOUT_SECONDS
		});
	} catch (_) {
		return null;
	}
	if (response.statusCode === 404 || response.statusCode === 422) return [];
	if (response.statusCode < 200 || response.statusCode >= 300) return null;
	const body = JSON.parse(JSON.stringify(response.json));
	if (!Array.isArray(body) || !body.every(isRateEntry)) return null;
	return body.map(({ date, base, quote, rate }) => ({ date, base, quote, rate }));
}

function cached(app, key, now, today, date) {
	let row;
	try {
		row = app.findFirstRecordByFilter('rate_cache', 'key = {:k}', { k: key });
	} catch (_) {
		return null;
	}
	const body = JSON.parse(row.getString('body') || '[]');
	const settled = body.length > 0 && date < today;
	if (settled || now - row.getInt('fetched_at') < VOLATILE_TTL_MS) return body;
	return null;
}

function remember(app, key, body, now) {
	let row;
	try {
		row = app.findFirstRecordByFilter('rate_cache', 'key = {:k}', { k: key });
	} catch (_) {
		row = new Record(app.findCollectionByNameOrId('rate_cache'));
		row.set('key', key);
	}
	row.set('body', JSON.stringify(body));
	row.set('fetched_at', now);
	app.save(row);
}

/** `GET /api/bananasplit/rates?date=&base=&quote=`: Frankfurter's `[{ date, base, quote, rate }]`. */
function handleRates(e, now) {
	requireVerified(e);
	const query = parseQuery(e);
	const key = `${query.date}|${query.base}|${query.quote}`;
	const today = utcToday(now);

	const hit = cached(e.app, key, now, today, query.date);
	if (hit) return e.json(200, hit);

	const body = fetchUpstream(query);
	if (body === null) {
		throw new ApiError(502, 'The exchange rate service is not available. Try again later.', {
			rates: new ValidationError('ratesUnavailable', 'ratesUnavailable')
		});
	}
	remember(e.app, key, body, now);
	return e.json(200, body);
}

/** Daily: drops cached rates nobody has asked for in a while. */
function pruneRateCache(app, now) {
	const old = app.findRecordsByFilter('rate_cache', 'fetched_at < {:t}', '', 0, 0, {
		t: now - RETENTION_MS
	});
	for (const row of old) app.delete(row);
	return old.length;
}

module.exports = { handleRates, pruneRateCache };
