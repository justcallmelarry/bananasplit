/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Recurring series (bananasplit#39): the `recurring_series` row behind a chain of expenses, kept in
// step with the expense write routes and the series routes. Occurrences themselves are made by the
// cron job in recurring.js. Every *Tx function runs inside the caller's transaction.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { today } = require(`${__hooks}/lib/dates.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);
const { findOrNull } = require(`${__hooks}/lib/sync.js`);
const { anchorDayOf, mayOccur, nextRecurringDate, nextRecurringOnOrAfter } = require(
	`${__hooks}/lib/recurrence.js`
);

const ANCHORED_RULES = ['MONTHLY', 'YEARLY'];

function participantIdOf(app, groupId, userId) {
	if (!userId) return '';
	const own = linkedParticipant(app, { id: groupId }, userId);
	return own ? own.id : '';
}

function logSeries(app, series, userId, type, expenseId, title) {
	logActivity(app, {
		groupId: series.getString('group'),
		userId,
		type,
		participantId: participantIdOf(app, series.getString('group'), userId),
		expenseId,
		seriesId: series.id,
		data: title
	});
}

function seriesOf(app, expense) {
	const id = expense.getString('series');
	return id ? findOrNull(app, 'recurring_series', id) : null;
}

/** The series' stored anchor, or undefined for a rule that has none. */
function anchorOf(series) {
	return series.getInt('anchor_day') || undefined;
}

/** Whether the series may still make an occurrence on `next`, before its end date (bananasplit#164). */
function mayContinue(series, next) {
	return mayOccur(series.getString('end_date'), next);
}

function applyRule(series, rule, expenseDate) {
	series.set('rule', rule);
	series.set('anchor_day', ANCHORED_RULES.includes(rule) ? anchorDayOf(expenseDate) || 0 : 0);
}

function endSeries(app, series, userId, expenseId, title) {
	series.set('status', 'ended');
	series.set('next_date', '');
	series.set('ended_at', today());
	app.save(series);
	logSeries(app, series, userId, 'RECURRING_ENDED', expenseId, title);
}

function startSeries(app, group, user, expense, rule, endDate) {
	const date = expense.getString('expense_date');
	const series = new Record(app.findCollectionByNameOrId('recurring_series'));
	series.set('group', group.id);
	applyRule(series, rule, date);
	series.set('end_date', endDate || '');
	series.set('status', 'active');
	series.set('next_date', nextRecurringDate(rule, date, anchorOf(series)));
	series.set('occurrences', 1);
	series.set('last_expense', expense.id);
	series.set('created_by', user.id);
	series.set('rev', 1);
	app.save(series);

	expense.set('series', series.id);
	app.save(expense);
	logSeries(app, series, user.id, 'RECURRING_CREATED', expense.id, expense.getString('title'));
}

/**
 * Brings the series behind `expense` in line with a create or update. `recurrence` is
 * `{ rule, endDate? }` or null, where an absent `endDate` keeps the series' own (bananasplit#164); `previous` is null for a create and `{ expenseDate }` for an update, the date before it.
 *
 * - No series yet and a rule: a series starts with this expense as its first occurrence.
 * - The latest occurrence of a series (the template future ones copy): rule null ends the series;
 *   a changed rule or date moves `next_date` (and the anchor) to follow it, and a changed end date
 *   is stored. When that leaves no occurrence before the end date, the series ends now.
 * - Older occurrences never change the series. A series that has ended is not revived: giving its
 *   latest occurrence a rule again starts a new one.
 */
function applyRecurrence(app, { group, user, expense, recurrence, previous }) {
	const rule = recurrence ? recurrence.rule : '';
	const endDate = recurrence ? recurrence.endDate : undefined;
	const series = seriesOf(app, expense);

	if (!series) {
		if (rule) startSeries(app, group, user, expense, rule, endDate);
		return;
	}
	if (series.getString('last_expense') !== expense.id) return;

	const status = series.getString('status');
	const title = expense.getString('title');
	if (status === 'ended') {
		if (!rule) return;
		series.set('last_expense', '');
		app.save(series);
		startSeries(app, group, user, expense, rule, endDate);
		return;
	}
	if (!rule) {
		endSeries(app, series, user.id, expense.id, title);
		return;
	}

	const date = expense.getString('expense_date');
	const changed = rule !== series.getString('rule') || (previous && previous.expenseDate !== date);
	const end = endDate === undefined ? series.getString('end_date') : endDate || '';
	const endChanged = end !== series.getString('end_date');
	if (!changed && !endChanged) return;
	if (changed) applyRule(series, rule, date);
	series.set('end_date', end);
	const next = nextRecurringDate(rule, date, anchorOf(series));
	if (!mayContinue(series, next)) {
		endSeries(app, series, user.id, expense.id, title);
		return;
	}
	if (status === 'active' && changed) series.set('next_date', next);
	app.save(series);
	logSeries(app, series, user.id, 'RECURRING_UPDATED', expense.id, title);
}

/**
 * Called before an expense is deleted. A series survives the deletion of its occurrences: when the
 * latest one goes, the newest remaining live occurrence becomes the template, and a series with
 * none left ends because there is nothing to copy.
 */
function onExpenseDeleting(app, user, expense) {
	const series = seriesOf(app, expense);
	if (!series || series.getString('last_expense') !== expense.id) return;

	const remaining = app.findRecordsByFilter(
		'expenses',
		"series = {:s} && id != {:e} && deleted_at = ''",
		'-expense_date,-created',
		1,
		0,
		{ s: series.id, e: expense.id }
	);
	if (remaining.length) {
		series.set('last_expense', remaining[0].id);
		app.save(series);
		return;
	}
	series.set('last_expense', '');
	if (series.getString('status') === 'ended') {
		app.save(series);
		return;
	}
	endSeries(app, series, user.id, expense.id, expense.getString('title'));
}

/**
 * Called after a soft-deleted occurrence is restored (bananasplit#177): if it is newer than the
 * series' template it becomes the template again. A series that ended stays ended.
 */
function onExpenseRestored(app, expense) {
	const series = seriesOf(app, expense);
	if (!series || series.getString('status') === 'ended') return;
	const current = templateOf(app, series);
	if (current) {
		const key = (e) => `${e.getString('expense_date')} ${e.getString('created')}`;
		if (key(current) >= key(expense)) return;
	}
	series.set('last_expense', expense.id);
	app.save(series);
}

/** The series of `group` with this id, or a 404 (also for one of another group). */
function findSeries(app, group, seriesId) {
	const series = findOrNull(app, 'recurring_series', seriesId);
	if (!series || series.getString('group') !== group.id) {
		throw new NotFoundError('Recurring expense not found.');
	}
	return series;
}

function templateOf(app, series) {
	const id = series.getString('last_expense');
	return id ? findOrNull(app, 'expenses', id) : null;
}

function templateInfo(app, series) {
	const template = templateOf(app, series);
	return {
		expenseId: template ? template.id : '',
		title: template ? template.getString('title') : ''
	};
}

function conflict(code) {
	return new ApiError(409, 'This recurring expense cannot be changed that way.', {
		status: new ValidationError(code, code)
	});
}

/** Pauses an active series. Pausing a paused one changes nothing; an ended one is a 409. */
function pauseSeriesTx(app, user, series) {
	const status = series.getString('status');
	if (status === 'ended') throw conflict('ended');
	if (status === 'paused') return series;
	series.set('status', 'paused');
	series.set('next_date', '');
	app.save(series);
	const { expenseId, title } = templateInfo(app, series);
	logSeries(app, series, user.id, 'RECURRING_PAUSED', expenseId, title);
	return series;
}

/**
 * Resumes a paused series. `skipMissed` schedules the first occurrence on or after today and
 * creates nothing for the time it was paused; without it the cron catches up on every period since
 * the latest occurrence, up to the series' end date. A series whose next occurrence would be past it
 * ends instead. An active series is left alone, an ended one is a 409.
 */
function resumeSeriesTx(app, user, series, skipMissed) {
	const status = series.getString('status');
	if (status === 'ended') throw conflict('ended');
	if (status === 'active') return series;

	const template = templateOf(app, series);
	if (!template) throw conflict('empty');
	const rule = series.getString('rule');
	const prior = template.getString('expense_date');
	const next = skipMissed
		? nextRecurringOnOrAfter(rule, prior, anchorOf(series), today())
		: nextRecurringDate(rule, prior, anchorOf(series));
	if (!mayContinue(series, next)) {
		endSeries(app, series, user.id, template.id, template.getString('title'));
		return series;
	}
	series.set('status', 'active');
	series.set('next_date', next);
	app.save(series);
	logSeries(app, series, user.id, 'RECURRING_RESUMED', template.id, template.getString('title'));
	return series;
}

/** Ends a series for good. Stopping an ended one changes nothing. */
function stopSeriesTx(app, user, series) {
	if (series.getString('status') === 'ended') return series;
	const { expenseId, title } = templateInfo(app, series);
	endSeries(app, series, user.id, expenseId, title);
	return series;
}

/**
 * Moves every active series of the group past the occurrences that came due while it was
 * archived, so unarchiving does not make a backlog of expenses: the next one is the first on or
 * after today; one whose end date that passes ends, as if it had run out by itself. Runs inside the
 * caller's transaction.
 */
function skipMissedOccurrences(app, groupId) {
	const day = today();
	const behind = app.findRecordsByFilter(
		'recurring_series',
		'group = {:g} && status = "active" && next_date != "" && next_date < {:day}',
		'',
		0,
		0,
		{ g: groupId, day }
	);
	for (const series of behind) {
		const template = templateOf(app, series);
		if (!template) continue;
		const next = nextRecurringOnOrAfter(
			series.getString('rule'),
			template.getString('expense_date'),
			anchorOf(series),
			day
		);
		if (!mayContinue(series, next)) {
			endSeries(app, series, '', template.id, template.getString('title'));
			continue;
		}
		series.set('next_date', next);
		app.save(series);
	}
}

module.exports = {
	applyRecurrence,
	endSeries,
	findSeries,
	logSeries,
	onExpenseDeleting,
	onExpenseRestored,
	pauseSeriesTx,
	resumeSeriesTx,
	skipMissedOccurrences,
	stopSeriesTx
};
