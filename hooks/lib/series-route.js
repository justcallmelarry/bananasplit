/// <reference path="../../pocketbase/pb_data/types.d.ts" />

const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
const { findSeries } = require(`${__hooks}/lib/series.js`);

/**
 * Runs `change(txApp, user, series)` on the series named in the path, in one transaction, for a
 * verified member of its group, and answers with the series record. Anyone else, an unknown group
 * and a series of another group get the same 404.
 */
function seriesAction(e, change) {
	requireVerified(e);
	const groupId = e.request.pathValue('groupId');
	writableGroup(e.app, groupId, e.auth.id);
	const saved = transaction(e.app, (txApp) => {
		const group = writableGroup(txApp, groupId, e.auth.id);
		return change(txApp, e.auth, findSeries(txApp, group, e.request.pathValue('seriesId')));
	});
	return e.json(200, e.app.findRecordById('recurring_series', saved.id));
}

module.exports = { seriesAction };
