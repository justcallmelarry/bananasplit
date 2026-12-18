/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// External ids (bananasplit#64): the integrator's own identifier for an expense makes creating one
// idempotent. The key is (group, external_source, external_id); the unique index on the expenses
// collection is the last line of defence, this module is the behaviour on top of it. Contract:
// docs/api.md.

const { defaultCategoryId } = require(`${__hooks}/lib/categories.js`);
const { isSoftDeleted } = require(`${__hooks}/lib/expense-deletion.js`);
const expenses = require(`${__hooks}/lib/expenses.js`);
const { fieldErrors, transaction } = require(`${__hooks}/lib/http.js`);
const { EXTERNAL_ID_MAX, EXTERNAL_SOURCE_MAX, parseExternalText, validateExpenseInput } = require(
	`${__hooks}/lib/validation.js`
);

const ON_CONFLICT = ['skip', 'update', 'error'];
const ATTEMPTS = 3;

const absent = (value) => value === undefined || value === null;

/** The conflict policy of a create: what to do when the key already belongs to an expense. */
function parseOnConflict(raw) {
	if (absent(raw)) return 'skip';
	if (typeof raw !== 'string' || !ON_CONFLICT.includes(raw)) {
		throw fieldErrors({ onConflict: 'invalid' });
	}
	return raw;
}

function parseFlag(body, key) {
	const value = body[key];
	if (absent(value)) return false;
	if (typeof value !== 'boolean') throw fieldErrors({ [key]: 'invalid' });
	return value;
}

/** `{ source, externalId }` from loose values; errors are keyed by `${prefix}source` / `externalId`. */
function parseKey(source, externalId, prefix = '') {
	const errors = {};
	const id = parseExternalText(externalId, EXTERNAL_ID_MAX);
	const src = parseExternalText(source, EXTERNAL_SOURCE_MAX);
	if (id.error) errors[`${prefix}externalId`] = id.error;
	else if (id.text === '') errors[`${prefix}externalId`] = 'required';
	if (src.error) errors[`${prefix}source`] = src.error;
	return { key: { source: src.text, externalId: id.text }, errors };
}

function findByKey(app, group, source, externalId) {
	try {
		return app.findFirstRecordByFilter(
			'expenses',
			'group = {:g} && external_source = {:s} && external_id = {:i}',
			{ g: group.id, s: source, i: externalId }
		);
	} catch (_) {
		return null;
	}
}

/** The newest tombstone of an expense that had this key, or null. */
function deletedByKey(app, group, source, externalId) {
	const rows = app.findRecordsByFilter(
		'tombstones',
		"collection = 'expenses' && group = {:g} && external_source = {:s} && external_id = {:i}",
		'-deleted_at',
		1,
		0,
		{ g: group.id, s: source, i: externalId }
	);
	return rows.length ? rows[0] : null;
}

/**
 * What a key's deletion is reported with: `{ deletedAt, expenseId }` from a soft-deleted expense
 * (bananasplit#177) or from a tombstone.
 */
function deletion(expense, tombstone) {
	return expense
		? { deletedAt: expense.getString('deleted_at'), expenseId: expense.id }
		: { deletedAt: tombstone.getString('deleted_at'), expenseId: tombstone.getString('record_id') };
}

/**
 * Whether the key belongs to an expense, a deleted one, or nothing. A soft-deleted expense counts
 * as deleted, as it did before deletions became soft.
 */
function lookupKey(app, group, source, externalId) {
	const expense = findByKey(app, group, source, externalId);
	if (expense && !isSoftDeleted(expense)) return { status: 'exists', expense };
	if (expense) return { status: 'deleted', deleted: deletion(expense, null) };
	const tombstone = deletedByKey(app, group, source, externalId);
	if (tombstone) return { status: 'deleted', deleted: deletion(null, tombstone) };
	return { status: 'unknown' };
}

const COMPARED = [
	'expenseDate',
	'title',
	'category',
	'amount',
	'originalAmount',
	'originalCurrency',
	'conversionRate',
	'paidBy',
	'paidFor',
	'splitMode',
	'isReimbursement',
	'notes'
];

function sortedPaidFor(rows) {
	return rows
		.map((row) => ({ participant: row.participant, shares: row.shares }))
		.sort((a, b) => (a.participant < b.participant ? -1 : 1));
}

function storedPayload(app, record) {
	const rows = app.findRecordsByFilter('expense_paid_for', 'expense = {:e}', '', 0, 0, {
		e: record.id
	});
	return {
		expenseDate: record.getString('expense_date'),
		title: record.getString('title'),
		category: record.getString('category'),
		amount: record.getInt('amount'),
		originalAmount: record.getInt('original_amount') || null,
		originalCurrency: record.getString('original_currency'),
		conversionRate: record.getFloat('conversion_rate') || null,
		paidBy: record.getString('paid_by'),
		paidFor: sortedPaidFor(
			rows.map((row) => ({
				participant: row.getString('participant'),
				shares: row.getInt('shares')
			}))
		),
		splitMode: record.getString('split_mode'),
		isReimbursement: record.getBool('is_reimbursement'),
		notes: record.getString('notes')
	};
}

/**
 * Whether the stored expense equals the normalised payload, and the fields that differ with both
 * values. Documents and recurrence are not compared: they are not what an importer drifts on.
 */
function compareWithPayload(app, record, input) {
	const stored = storedPayload(app, record);
	const wanted = Object.assign({}, input, {
		category: input.category || defaultCategoryId(app),
		paidFor: sortedPaidFor(input.paidFor)
	});
	const diff = [];
	for (const field of COMPARED) {
		if (JSON.stringify(stored[field]) !== JSON.stringify(wanted[field])) {
			diff.push({ field, stored: stored[field], submitted: wanted[field] });
		}
	}
	return { matches: diff.length === 0, diff };
}

/**
 * Creates the expense for `input`'s key unless the key is taken, honouring `onConflict`. Runs
 * inside a transaction. Statuses: `created`; `exists` (the stored expense stays, `matches` and
 * `diff` say how it compares); `updated` (`update` mode, payload applied); `conflict` (`error`
 * mode, nothing written); `deleted` (the key's expense was deleted and `recreateDeleted` is off). A
 * soft-deleted expense counts as deleted; recreating purges it first, freeing the key.
 * `options.owed` and `options.log` are the Spliit import's (see createExpenseTx).
 */
function keyedCreateTx(app, group, user, input, id, options) {
	let existing = findByKey(app, group, input.externalSource, input.externalId);
	if (existing && isSoftDeleted(existing)) {
		if (!options.recreateDeleted) return { status: 'deleted', deleted: deletion(existing, null) };
		app.delete(existing);
		existing = null;
	}
	if (existing) {
		if (id && id !== existing.id) {
			throw new ApiError(409, 'The id belongs to another expense than the external id.', {
				id: new ValidationError('mismatch', 'mismatch')
			});
		}
		const { matches, diff } = compareWithPayload(app, existing, input);
		if (options.onConflict === 'error')
			return { status: 'conflict', expense: existing, matches, diff };
		if (options.onConflict === 'update' && !matches) {
			const updated = expenses.updateExpenseTx(app, group, user, existing, input);
			return { status: 'updated', expense: updated, matches: true, diff };
		}
		return { status: 'exists', expense: existing, matches, diff };
	}

	if (!options.recreateDeleted) {
		const tombstone = deletedByKey(app, group, input.externalSource, input.externalId);
		if (tombstone) return { status: 'deleted', deleted: deletion(null, tombstone) };
	}
	const expense = expenses.createExpenseTx(app, group, user, input, id, {
		owed: options.owed,
		log: options.log
	});
	return { status: 'created', expense, matches: true, diff: [] };
}

/** A 4xx the caller caused, as opposed to a failure of the database (a lost race, a lock). */
function isClientError(err) {
	return Boolean(err) && typeof err.status === 'number' && err.status >= 400 && err.status < 500;
}

/**
 * `keyedCreateTx` in its own transaction, safe against concurrent requests with the same key: a
 * request that loses the race fails on the unique index or the database lock, finds the winner
 * and answers `exists`; a failure with no winner is retried.
 */
function keyedCreate(app, group, user, input, id, options) {
	let lastError = null;
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
		try {
			return transaction(app, (txApp) => {
				const fresh = expenses.writableGroup(txApp, group.id, user.id);
				return keyedCreateTx(txApp, fresh, user, input, id, options);
			});
		} catch (err) {
			if (isClientError(err)) throw err;
			lastError = err;
			const winner = findByKey(app, group, input.externalSource, input.externalId);
			if (winner && !isSoftDeleted(winner)) {
				const { matches, diff } = compareWithPayload(app, winner, input);
				return { status: 'exists', expense: winner, matches, diff };
			}
		}
	}
	throw lastError;
}

/** The stored expense with its paid-for rows and documents, as the expense routes return it. */
function enriched(e, expense) {
	const record = e.app.findRecordById('expenses', expense.id);
	$apis.enrichRecord(e, record, ...expenses.RESPONSE_EXPANDS);
	return record;
}

/** The single-create response for an outcome of `keyedCreate`. */
function respond(e, outcome) {
	if (outcome.status === 'deleted') {
		return e.json(410, Object.assign({ status: 'deleted' }, outcome.deleted));
	}
	const body = {
		status: outcome.status,
		expense: enriched(e, outcome.expense),
		matches: outcome.matches
	};
	if (outcome.diff && outcome.diff.length) body.diff = outcome.diff;
	if (outcome.status === 'conflict') {
		return e.json(409, {
			status: 409,
			message: 'An expense with this external id already exists.',
			data: { externalId: { code: 'exists', message: 'exists' } },
			expense: body.expense,
			matches: body.matches,
			diff: body.diff || []
		});
	}
	return e.json(outcome.status === 'created' ? 201 : 200, body);
}

module.exports = {
	compareWithPayload,
	enriched,
	findByKey,
	keyedCreate,
	keyedCreateTx,
	lookupKey,
	parseFlag,
	parseKey,
	parseOnConflict,
	respond
};
