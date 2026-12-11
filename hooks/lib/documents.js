/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Documents (receipt photos) on expenses (bananasplit#41). Members upload straight to the
// `expense_documents` collection; the expense routes attach them. What the collection rules cannot
// see, the environment, is enforced here.

const { getEnv, parseBool } = require(`${__hooks}/lib/env.js`);
const { fieldErrors } = require(`${__hooks}/lib/http.js`);

/** A document nobody attached within this long is an abandoned upload. */
const ORPHAN_AGE_MS = 24 * 60 * 60 * 1000;

function documentsEnabled() {
	return parseBool(getEnv('ENABLE_EXPENSE_DOCUMENTS'));
}

/** Documents per group, from `MAX_DOCUMENTS_PER_GROUP`; 0 means no cap. */
function groupCap() {
	const cap = parseInt(getEnv('MAX_DOCUMENTS_PER_GROUP') || '', 10);
	return cap > 0 ? cap : 0;
}

/**
 * Runs for an upload through the API, before it is stored. Superusers are exempt: their uploads
 * are administration, not the feature.
 */
function checkUpload(app, record) {
	if (!documentsEnabled()) throw new ForbiddenError('Expense documents are turned off.');
	const cap = groupCap();
	if (!cap) return;
	const stored = app.countRecords(
		'expense_documents',
		$dbx.hashExp({ group: record.getString('group') })
	);
	if (stored >= cap) throw fieldErrors({ file: 'groupLimit' });
}

/** Hourly: deletes (with their files) uploads that were never attached to an expense. */
function pruneOrphanDocuments(app, now = Date.now()) {
	const stale = app.findRecordsByFilter(
		'expense_documents',
		"expense = '' && created < {:before}",
		'',
		0,
		0,
		{ before: new Date(now - ORPHAN_AGE_MS).toISOString().replace('T', ' ') }
	);
	for (const doc of stale) app.delete(doc);
	return stale.length;
}

module.exports = { checkUpload, documentsEnabled, groupCap, pruneOrphanDocuments };
