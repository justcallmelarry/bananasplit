/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// External ids (bananasplit#64): the integrator's own identifier for an expense makes creating one
// idempotent. The key is (group, external_source, external_id); the unique index on the expenses
// collection is the last line of defence, this module is the behaviour on top of it. Contract:
// docs/api.md.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { defaultCategoryId } = require(`${__hooks}/lib/categories.js`);
const { today } = require(`${__hooks}/lib/dates.js`);
const { getEnv } = require(`${__hooks}/lib/env.js`);
const expenses = require(`${__hooks}/lib/expenses.js`);
const { fieldErrors, transaction } = require(`${__hooks}/lib/http.js`);
const { EXTERNAL_ID_MAX, EXTERNAL_SOURCE_MAX, parseExternalText, validateExpenseInput } = require(
	`${__hooks}/lib/validation.js`
);

const ON_CONFLICT = ['skip', 'update', 'error'];
const MAX_LOOKUP_ITEMS = 1000;
const DEFAULT_MAX_BATCH_ITEMS = 500;
const DEFAULT_BATCH_RATE = 30;
const BATCH_RATE_WINDOW_MS = 10 * 60 * 1000;
const ATTEMPTS = 3;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const absent = (value) => value === undefined || value === null;

function maxBatchItems() {
	const n = Number(getEnv('MAX_BATCH_ITEMS'));
	return Number.isInteger(n) && n >= 1 ? n : DEFAULT_MAX_BATCH_ITEMS;
}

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

/** Whether the key belongs to an expense, a deleted one, or nothing. */
function lookupKey(app, group, source, externalId) {
	const expense = findByKey(app, group, source, externalId);
	if (expense) return { status: 'exists', expense };
	const tombstone = deletedByKey(app, group, source, externalId);
	if (tombstone) return { status: 'deleted', tombstone };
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
 * mode, nothing written); `deleted` (the key's expense was deleted and `recreateDeleted` is off).
 */
function keyedCreateTx(app, group, user, input, id, options) {
	const existing = findByKey(app, group, input.externalSource, input.externalId);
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
			const updated = expenses.updateExpenseTx(app, group, user, existing, input, null, {
				log: options.log
			});
			return { status: 'updated', expense: updated, matches: true, diff };
		}
		return { status: 'exists', expense: existing, matches, diff };
	}

	if (!options.recreateDeleted) {
		const tombstone = deletedByKey(app, group, input.externalSource, input.externalId);
		if (tombstone) return { status: 'deleted', tombstone };
	}
	const expense = expenses.createExpenseTx(app, group, user, input, id, { log: options.log });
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
				const fresh = expenses.memberGroup(txApp, group.id, user.id);
				return keyedCreateTx(txApp, fresh, user, input, id, options);
			});
		} catch (err) {
			if (isClientError(err)) throw err;
			lastError = err;
			const winner = findByKey(app, group, input.externalSource, input.externalId);
			if (winner) {
				const { matches, diff } = compareWithPayload(app, winner, input);
				return { status: 'exists', expense: winner, matches, diff };
			}
		}
	}
	throw lastError;
}

/** Field codes of a thrown ApiError, `{ path: code }`; empty for any other error. */
function errorCodes(err) {
	const codes = {};
	const data = err && err.data;
	if (!data) return codes;
	for (const path in data) {
		const entry = data[path];
		codes[path] = typeof entry.code === 'function' ? entry.code() : String(entry.code || entry);
	}
	return codes;
}

/** Counts a window of batch calls per user, in the app-wide store shared by all request runtimes. */
function throttleBatch(app, userId) {
	const raw = getEnv('BATCH_RATE_LIMIT');
	const limit = raw === undefined ? DEFAULT_BATCH_RATE : Number(raw);
	if (!Number.isInteger(limit) || limit <= 0) return;
	const store = app.store();
	const key = `batchRate:${userId}`;
	const now = Date.now();
	let state = { start: now, count: 0 };
	const saved = store.get(key);
	if (saved) {
		const parsed = JSON.parse(String(saved));
		if (now - parsed.start < BATCH_RATE_WINDOW_MS) state = parsed;
	}
	state.count += 1;
	store.set(key, JSON.stringify(state));
	if (state.count > limit) {
		throw new TooManyRequestsError('Too many batch requests. Try again later.');
	}
}

/** The stored expense with its paid-for rows, as the expense routes return it. */
function enriched(e, expense) {
	const record = e.app.findRecordById('expenses', expense.id);
	$apis.enrichRecord(e, record, expenses.PAID_FOR_EXPAND);
	return record;
}

/** The single-create response for an outcome of `keyedCreate`. */
function respond(e, outcome) {
	if (outcome.status === 'deleted') {
		return e.json(410, {
			status: 'deleted',
			deletedAt: outcome.tombstone.getString('deleted_at'),
			expenseId: outcome.tombstone.getString('record_id')
		});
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

function emptyCounts() {
	return { created: 0, exists: 0, updated: 0, deleted: 0, invalid: 0, error: 0, rolledBack: 0 };
}

/**
 * One batch item. Returns the item's result; `write` runs the keyed create (in the item's own
 * transaction, or the batch's single one when atomic).
 */
function batchItem(raw, index, options, seen, write) {
	const result = { index, externalId: '', status: 'invalid' };
	if (!isObject(raw)) return Object.assign(result, { errors: { '': 'invalid' } });
	if (typeof raw.externalId === 'string') result.externalId = raw.externalId.trim();

	const { value, errors } = validateExpenseInput(raw, today());
	if (errors) return Object.assign(result, { errors });
	result.externalId = value.externalId;
	if (!value.externalId) return Object.assign(result, { errors: { externalId: 'required' } });

	const key = JSON.stringify([value.externalSource, value.externalId]);
	if (seen.has(key))
		return Object.assign(result, { errors: { externalId: 'duplicateExternalId' } });
	seen.add(key);

	try {
		const id = expenses.clientRecordId(raw);
		const outcome = write(value, id);
		if (outcome.status === 'conflict') {
			return Object.assign(result, {
				status: 'error',
				expenseId: outcome.expense.id,
				errors: { externalId: 'exists' }
			});
		}
		result.status = outcome.status;
		if (outcome.expense) result.expenseId = outcome.expense.id;
		if (outcome.status === 'exists' || outcome.status === 'updated') {
			result.matches = outcome.matches;
			if (outcome.diff.length) result.diff = outcome.diff;
		}
		if (outcome.status === 'deleted') result.deletedAt = outcome.tombstone.getString('deleted_at');
		return result;
	} catch (err) {
		const codes = errorCodes(err);
		if (Object.keys(codes).length)
			return Object.assign(result, { status: 'invalid', errors: codes });
		return Object.assign(result, {
			status: 'error',
			errors: { '': isClientError(err) ? String(err.message) : 'failed' }
		});
	}
}

function batchSource(items) {
	const sources = [];
	for (const item of items) {
		if (isObject(item) && typeof item.externalSource === 'string') {
			const source = item.externalSource.trim();
			if (!sources.includes(source)) sources.push(source);
		} else if (!sources.includes('')) {
			sources.push('');
		}
	}
	return sources.length === 1 ? sources[0] : null;
}

function logBatch(app, group, user, source, counts) {
	if (counts.created + counts.updated === 0) return;
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'EXPENSES_BATCH_CREATED',
		participantId: expenses.participantIdOf(app, group, user.id),
		data: JSON.stringify({
			source,
			created: counts.created,
			exists: counts.exists,
			updated: counts.updated,
			failed: counts.invalid + counts.error
		})
	});
}

const ROLLED_BACK = 'rolledBack';

/**
 * Runs a batch body `{ onConflict, atomic, recreateDeleted, expenses }`. Returns `{ committed,
 * items, counts }`. Not atomic: every item has its own transaction, so valid items are kept and a
 * re-run finishes the rest. Atomic: one transaction, any `invalid` or `error` item undoes all of
 * it and the others are reported `rolledBack`.
 */
function runBatch(app, group, user, body) {
	const onConflict = parseOnConflict(body.onConflict);
	const recreateDeleted = parseFlag(body, 'recreateDeleted');
	const atomic = parseFlag(body, 'atomic');
	if (!Array.isArray(body.expenses) || body.expenses.length === 0) {
		throw fieldErrors({ expenses: 'invalid' });
	}
	if (body.expenses.length > maxBatchItems()) throw fieldErrors({ expenses: 'tooMany' });

	const list = body.expenses;
	const source = batchSource(list);
	const options = { onConflict, recreateDeleted, log: false };
	const seen = new Set();
	let items;

	let committed = true;
	if (atomic) {
		let collected = null;
		const sentinel = {};
		try {
			items = transaction(app, (txApp) => {
				const fresh = expenses.memberGroup(txApp, group.id, user.id);
				const results = list.map((raw, index) =>
					batchItem(raw, index, options, seen, (input, id) =>
						keyedCreateTx(txApp, fresh, user, input, id, options)
					)
				);
				collected = results;
				if (results.some((r) => r.status === 'invalid' || r.status === 'error')) throw sentinel;
				logBatch(txApp, fresh, user, source, tally(results));
				return results;
			});
		} catch (err) {
			if (err !== sentinel) throw err;
			committed = false;
			items = collected.map((r) =>
				r.status === 'invalid' || r.status === 'error'
					? r
					: { index: r.index, externalId: r.externalId, status: ROLLED_BACK }
			);
		}
	} else {
		items = list.map((raw, index) =>
			batchItem(raw, index, options, seen, (input, id) =>
				keyedCreate(app, group, user, input, id, options)
			)
		);
		const counts = tally(items);
		if (counts.created + counts.updated > 0) {
			transaction(app, (txApp) => logBatch(txApp, group, user, source, counts));
		}
	}
	return { committed, items, counts: tally(items) };
}

function tally(items) {
	const counts = emptyCounts();
	for (const item of items) if (item.status in counts) counts[item.status] += 1;
	return counts;
}

module.exports = {
	MAX_LOOKUP_ITEMS,
	ROLLED_BACK,
	compareWithPayload,
	enriched,
	findByKey,
	keyedCreate,
	lookupKey,
	parseFlag,
	parseKey,
	parseOnConflict,
	respond,
	runBatch,
	throttleBatch
};
