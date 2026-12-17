/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Soft-deleted expenses (bananasplit#177). Deleting an expense only sets `deleted_at` and
// `purge_at` (expenses.js); it stays restorable until `purge_at`, and the daily purge job here
// removes it for good afterwards, writing the tombstone that tells devices it is gone.

const { getEnv } = require(`${__hooks}/lib/env.js`);

const DEFAULT_GRACE_DAYS = 30;
const MAX_GRACE_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;

/** `EXPENSE_DELETION_GRACE_DAYS`: a whole number of days from 1 to 3650, otherwise 30. */
function graceDays() {
	const raw = getEnv('EXPENSE_DELETION_GRACE_DAYS');
	if (raw === undefined || !/^\d+$/.test(raw)) return DEFAULT_GRACE_DAYS;
	const days = Number(raw);
	return days >= 1 && days <= MAX_GRACE_DAYS ? days : DEFAULT_GRACE_DAYS;
}

/** A PocketBase date value for `ms` since the epoch. */
function dateValue(ms) {
	return new Date(ms).toISOString().replace('T', ' ');
}

function isSoftDeleted(expense) {
	return !expense.getDateTime('deleted_at').isZero();
}

/** The purge date as milliseconds since the epoch. */
function purgeAtMs(expense) {
	return Date.parse(expense.getString('purge_at').replace(' ', 'T'));
}

/** Marks the expense deleted as of `now`, to be purged a grace period later. */
function markDeleted(expense, now = Date.now()) {
	expense.set('deleted_at', dateValue(now));
	expense.set('purge_at', dateValue(now + graceDays() * DAY_MS));
}

function clearDeleted(expense) {
	expense.set('deleted_at', '');
	expense.set('purge_at', '');
}

/**
 * Deletes the soft-deleted expenses whose purge date has passed, each in its own transaction, so
 * one that fails stays for the next run. Paid-for rows and documents go by cascade, and the
 * delete hook writes the tombstone. Returns `{ purged, failed }` with expense ids.
 */
function purgeDeletedExpenses(app, now = Date.now()) {
	const logger = app.logger();
	const due = app.findRecordsByFilter(
		'expenses',
		"purge_at != '' && purge_at <= {:now}",
		'purge_at',
		0,
		0,
		{ now: dateValue(now) }
	);
	const purged = [];
	const failed = [];
	for (const found of due) {
		try {
			app.runInTransaction((txApp) => {
				let expense;
				try {
					expense = txApp.findRecordById('expenses', found.id);
				} catch (_) {
					return;
				}
				if (!isSoftDeleted(expense) || purgeAtMs(expense) > now) return;
				txApp.delete(expense);
			});
			purged.push(found.id);
		} catch (err) {
			failed.push(found.id);
			logger.error('expense purge failed', 'expense', found.id, 'error', String(err));
		}
	}
	if (due.length) {
		logger.info('deleted expenses purged', 'due', due.length, 'purged', purged.length);
	}
	return { purged, failed };
}

module.exports = {
	clearDeleted,
	graceDays,
	isSoftDeleted,
	markDeleted,
	purgeAtMs,
	purgeDeletedExpenses
};
