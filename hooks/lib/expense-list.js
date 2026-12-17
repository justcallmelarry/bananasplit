/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Listing a group's expenses for scripts (bananasplit#162). Newest first by date, then by id, and
// paged by a cursor that names the last row sent: the next page starts after that position, so a
// write elsewhere never repeats or skips a row that was already there (an offset would). Contract:
// docs/api.md.

const { fieldErrors } = require(`${__hooks}/lib/http.js`);
const { isCalendarDate, resolveFriendlyBody } = require(`${__hooks}/lib/validation.js`);
const { friendlyDirectory } = require(`${__hooks}/lib/expenses.js`);

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const CURSOR = /^(\d{4}-\d{2}-\d{2})_([a-z0-9]{15})$/;

/** The query as filters, or a 400 naming every field that is wrong. */
function parseListQuery(app, group, query) {
	const get = (name) => String(query.get(name) || '').trim();
	const errors = {};
	const out = { limit: DEFAULT_LIMIT, from: '', to: '', source: '', category: '', participant: '' };

	const limit = get('limit');
	if (limit !== '') {
		const n = Number(limit);
		if (!/^\d+$/.test(limit) || n < 1 || n > MAX_LIMIT) errors.limit = 'invalid';
		else out.limit = n;
	}
	for (const name of ['from', 'to']) {
		const value = get(name);
		if (value === '') continue;
		if (isCalendarDate(value)) out[name] = value;
		else errors[name] = 'invalidDate';
	}
	if (out.from && out.to && out.from > out.to) errors.to = 'beforeFrom';

	const cursor = get('cursor');
	if (cursor !== '') {
		const match = CURSOR.exec(cursor);
		if (!match || !isCalendarDate(match[1])) errors.cursor = 'invalid';
		else out.cursor = { date: match[1], id: match[2] };
	}

	out.source = get('source');

	// Names and category keys resolve exactly as in an expense body (bananasplit#65).
	const friendly = {};
	if (get('participant') !== '') friendly.paidBy = get('participant');
	if (get('category') !== '') friendly.category = get('category');
	if (Object.keys(friendly).length) {
		const resolved = resolveFriendlyBody(friendly, friendlyDirectory(app, group));
		if (resolved.errors) {
			if (resolved.errors.paidBy) errors.participant = resolved.errors.paidBy;
			if (resolved.errors.category) errors.category = resolved.errors.category;
		} else {
			out.participant = resolved.body.paidBy || '';
			out.category = resolved.body.category || '';
		}
	}

	if (Object.keys(errors).length) throw fieldErrors(errors);
	return out;
}

/**
 * One page of the group's live expenses (soft-deleted ones are left out, like the deletions they
 * used to be) and the cursor of the next, null when this is the last.
 */
function listExpenses(app, group, filters) {
	const where = ['group = {:group}', "deleted_at = ''"];
	const params = { group: group.id };
	if (filters.from) {
		where.push('expense_date >= {:from}');
		params.from = filters.from;
	}
	if (filters.to) {
		where.push('expense_date <= {:to}');
		params.to = filters.to;
	}
	if (filters.source) {
		where.push('external_source = {:source}');
		params.source = filters.source;
	}
	if (filters.category) {
		where.push('category = {:category}');
		params.category = filters.category;
	}
	if (filters.participant) {
		where.push(
			'(paid_by = {:participant} || expense_paid_for_via_expense.participant ?= {:participant})'
		);
		params.participant = filters.participant;
	}
	if (filters.cursor) {
		where.push('(expense_date < {:afterDate} || (expense_date = {:afterDate} && id < {:afterId}))');
		params.afterDate = filters.cursor.date;
		params.afterId = filters.cursor.id;
	}

	const rows = app.findRecordsByFilter(
		'expenses',
		where.join(' && '),
		'-expense_date,-id',
		filters.limit + 1,
		0,
		params
	);
	const page = rows.slice(0, filters.limit);
	const last = page[page.length - 1];
	const nextCursor =
		rows.length > filters.limit && last ? `${last.getString('expense_date')}_${last.id}` : null;
	return { page, nextCursor };
}

module.exports = { DEFAULT_LIMIT, MAX_LIMIT, listExpenses, parseListQuery };
