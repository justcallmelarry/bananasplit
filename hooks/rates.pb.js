/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Exchange rates (bananasplit#40). Verified accounts only; the provider is Frankfurter v2 at
// RATES_API_BASE_URL (default https://api.frankfurter.dev). Contract: docs/api.md.

// Query { date: YYYY-MM-DD, base: ABC, quote: ABC }. Answers the provider's list
// [{ date, base, quote, rate }]: empty when there is no rate, and `date` is the day the rate is
// from, which can be earlier than asked. 400 for bad parameters, 502 when the provider fails.
routerAdd(
	'GET',
	'/api/bananasplit/rates',
	(e) => {
		const { handleRates } = require(`${__hooks}/lib/rates.js`);
		return handleRates(e, Date.now());
	},
	$apis.requireAuth('users')
);

cronAdd('pruneRateCache', '31 3 * * *', () => {
	const { pruneRateCache } = require(`${__hooks}/lib/rates.js`);
	pruneRateCache($app, Date.now());
});
