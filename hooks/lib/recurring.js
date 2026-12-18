/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// The recurring-expense cron job (bananasplit#39): turns every due series into the expenses it
// owes, one per missed period, each a plain independent expense.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { today } = require(`${__hooks}/lib/dates.js`);
const { writePaidFor } = require(`${__hooks}/lib/expenses.js`);
const { nextExpenseNumber } = require(`${__hooks}/lib/expense-numbers.js`);
const { mayOccur, nextRecurringDate } = require(`${__hooks}/lib/recurrence.js`);
const { endSeries } = require(`${__hooks}/lib/series.js`);
const { findOrNull } = require(`${__hooks}/lib/sync.js`);

/** Per series and run, so a series that was due for years cannot hold the job for long. */
const MAX_OCCURRENCES_PER_RUN = 100;

const COPIED_FIELDS = [
	'title',
	'category',
	'amount',
	'original_amount',
	'original_currency',
	'conversion_rate',
	'paid_by',
	'is_reimbursement',
	'split_mode',
	'notes',
	'created_by'
];

function sharesOf(app, template) {
	return app
		.findRecordsByFilter('expense_paid_for', 'expense = {:e}', '', 0, 0, { e: template.id })
		.map((row) => ({ participant: row.getString('participant'), shares: row.getInt('shares') }));
}

/**
 * The template's split without the participants deactivated since (bananasplit#151), so an
 * occurrence does not quietly include someone who left. Fixed amounts and percentages keep every
 * row, since leaving one out would change what the others owe, and a split that would be left
 * empty stays as it is.
 */
function currentShares(app, template) {
	const rows = sharesOf(app, template);
	const mode = template.getString('split_mode');
	if (mode !== 'EVENLY' && mode !== 'BY_SHARES') return rows;
	const inactive = new Set(
		app
			.findRecordsByFilter('participants', 'group = {:g} && inactive = true', '', 0, 0, {
				g: template.getString('group')
			})
			.map((p) => p.id)
	);
	const kept = rows.filter((row) => !inactive.has(row.participant));
	return kept.length ? kept : rows;
}

/**
 * Creates the occurrences of one series that are due on `day`. Runs in its own transaction and
 * re-reads the series inside it, so a run that overlaps another, or a series paused, ended or
 * edited in the meantime, is never acted on twice. It stops at the series' end date (bananasplit#164)
 * and then ends the series, logged without a user. Returns the number of expenses created.
 */
function materializeSeriesTx(app, seriesId, day) {
	const series = findOrNull(app, 'recurring_series', seriesId);
	if (!series || series.getString('status') !== 'active') return 0;
	const due = series.getString('next_date');
	if (!due || due > day) return 0;

	const group = findOrNull(app, 'groups', series.getString('group'));
	if (!group || !group.getDateTime('delete_at').isZero()) return 0;
	// An archived group is over; unarchiving skips what came due meanwhile (group-archive.js).
	if (!group.getDateTime('archived_at').isZero()) return 0;
	const templateId = series.getString('last_expense');
	const template = templateId ? findOrNull(app, 'expenses', templateId) : null;
	if (!template || !template.getDateTime('deleted_at').isZero()) return 0;

	const rule = series.getString('rule');
	const anchor = series.getInt('anchor_day') || undefined;
	const endDate = series.getString('end_date');
	const paidFor = currentShares(app, template);
	const collection = app.findCollectionByNameOrId('expenses');

	let date = due;
	let last = template;
	let created = 0;
	while (date && date <= day && created < MAX_OCCURRENCES_PER_RUN && mayOccur(endDate, date)) {
		const expense = new Record(collection);
		expense.set('group', group.id);
		expense.set('number', nextExpenseNumber(app, group.id));
		expense.set('expense_date', date);
		for (const field of COPIED_FIELDS) expense.set(field, template.get(field));
		expense.set('recurrence_rule', rule);
		expense.set('series', series.id);
		expense.set('rev', 1);
		app.save(expense);
		writePaidFor(app, expense, {
			amount: template.getInt('amount'),
			splitMode: template.getString('split_mode'),
			paidFor
		});
		logActivity(app, {
			groupId: group.id,
			userId: '',
			type: 'RECURRING_OCCURRENCE',
			expenseId: expense.id,
			seriesId: series.id,
			data: expense.getString('title')
		});
		last = expense;
		created++;
		date = nextRecurringDate(rule, date, anchor);
	}

	series.set('last_expense', last.id);
	series.set('occurrences', series.getInt('occurrences') + created);
	series.set('next_date', date);
	if (mayOccur(endDate, date)) app.save(series);
	else endSeries(app, series, '', last.id, last.getString('title'));
	return created;
}

/** Runs every due series; one that fails is logged and left for the next run. */
function materializeRecurring(app) {
	const day = today();
	const logger = app.logger();
	const due = app.findRecordsByFilter(
		'recurring_series',
		"status = 'active' && next_date != '' && next_date <= {:day}",
		'next_date,created',
		0,
		0,
		{ day }
	);
	let created = 0;
	for (const series of due) {
		try {
			app.runInTransaction((txApp) => {
				created += materializeSeriesTx(txApp, series.id, day);
			});
		} catch (err) {
			logger.error(
				'Recurring expenses failed for a series',
				'series',
				series.id,
				'error',
				String(err)
			);
		}
	}
	if (due.length) logger.info('recurring expenses created', 'due', due.length, 'created', created);
	return created;
}

module.exports = { materializeRecurring, materializeSeriesTx };
