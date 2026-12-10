/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Recurring expenses (bananasplit#39). A series is created, changed and ended by the expense
// write routes; these routes pause, resume and stop it, and the cron job makes the occurrences that
// have fallen due. Series rows are readable by members through the collection API and are never
// written by clients. Each route answers with the series record, so repeating a request is
// harmless. Contract: docs/api.md.

// Pauses an active series. 409 when it has ended.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/series/{seriesId}/pause',
	(e) => {
		const { seriesAction } = require(`${__hooks}/lib/series-route.js`);
		const { pauseSeriesTx } = require(`${__hooks}/lib/series.js`);

		return seriesAction(e, pauseSeriesTx);
	},
	$apis.requireAuth('users')
);

// Resumes a paused series. Body: { skipMissed?: boolean } (default true). With it the first new
// occurrence is the next date on or after today and nothing is made for the time it was paused;
// without it the cron job catches up on every missed period. 409 when it has ended.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/series/{seriesId}/resume',
	(e) => {
		const { fieldErrors, jsonBody } = require(`${__hooks}/lib/http.js`);
		const { seriesAction } = require(`${__hooks}/lib/series-route.js`);
		const { resumeSeriesTx } = require(`${__hooks}/lib/series.js`);

		return seriesAction(e, (txApp, user, series) => {
			const { skipMissed } = jsonBody(e);
			if (skipMissed !== undefined && skipMissed !== null && typeof skipMissed !== 'boolean') {
				throw fieldErrors({ skipMissed: 'invalid' });
			}
			return resumeSeriesTx(txApp, user, series, skipMissed !== false);
		});
	},
	$apis.requireAuth('users')
);

// Ends a series for good: it can't be resumed, and its expenses stay.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/series/{seriesId}/stop',
	(e) => {
		const { seriesAction } = require(`${__hooks}/lib/series-route.js`);
		const { stopSeriesTx } = require(`${__hooks}/lib/series.js`);

		return seriesAction(e, stopSeriesTx);
	},
	$apis.requireAuth('users')
);

cronAdd('materializeRecurring', '7 * * * *', () => {
	const { materializeRecurring } = require(`${__hooks}/lib/recurring.js`);
	materializeRecurring($app);
});
