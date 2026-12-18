/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Expense writes shared by the expense routes (bananasplit#22), the external-id routes
// (hooks/lib/external.js, bananasplit#64) and the Spliit import (hooks/lib/spliit-import.js,
// bananasplit#45). Every *Tx function expects to run inside one transaction (`transaction()` in
// http.js) and throws an ApiError to abort it.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { diffExpense, snapshotExpense } = require(`${__hooks}/lib/expense-changes.js`);
const { nextExpenseNumber } = require(`${__hooks}/lib/expense-numbers.js`);
const { defaultCategoryId } = require(`${__hooks}/lib/categories.js`);
const { today } = require(`${__hooks}/lib/dates.js`);
const { fieldErrors } = require(`${__hooks}/lib/http.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);
const { clearDeleted, isSoftDeleted, markDeleted, purgeAtMs } = require(
	`${__hooks}/lib/expense-deletion.js`
);
const { applyRecurrence, onExpenseDeleting, onExpenseRestored } = require(
	`${__hooks}/lib/series.js`
);
const { computeOwed, SplitError } = require(`${__hooks}/lib/splits.js`);
const { findOrNull, tombstoneExists } = require(`${__hooks}/lib/sync.js`);
const { MAX_AMOUNT_MINOR, resolveFriendlyBody, validateExpenseInput } = require(
	`${__hooks}/lib/validation.js`
);

const PAID_FOR_EXPAND = 'expense_paid_for_via_expense';
const DOCUMENTS_EXPAND = 'expense_documents_via_expense';
/** What a write answers with: the expense, its owed rows and its documents. */
const RESPONSE_EXPANDS = [PAID_FOR_EXPAND, DOCUMENTS_EXPAND];

const CLIENT_ID_PATTERN = /^[a-z0-9]{15}$/;

/** The group, if `userId` is a member; otherwise the same 404 as for a group that doesn't exist. */
function memberGroup(app, groupId, userId) {
	const group = findOrNull(app, 'groups', groupId);
	if (!group || !group.getStringSlice('members').includes(userId)) {
		throw new NotFoundError('Group not found.');
	}
	return group;
}

/**
 * Like `memberGroup`, for routes that change the group's content: a group scheduled for deletion
 * is read-only until it is restored (423 `group: scheduledForDeletion`).
 */
function writableGroup(app, groupId, userId) {
	const group = memberGroup(app, groupId, userId);
	if (!group.getDateTime('delete_at').isZero()) {
		throw new ApiError(423, 'This group is scheduled for deletion. Restore it to change it.', {
			group: new ValidationError('scheduledForDeletion', 'scheduledForDeletion')
		});
	}
	return group;
}

/**
 * What the friendly forms of a payload (names, keys, decimal strings, `split`) may refer to: the
 * group's participants and every category.
 */
function friendlyDirectory(app, group) {
	return {
		participants: app
			.findRecordsByFilter('participants', 'group = {:g}', 'name', 0, 0, { g: group.id })
			.map((p) => ({ id: p.id, name: p.getString('name') })),
		categories: app
			.findAllRecords('categories')
			.map((c) => ({ id: c.id, key: c.getString('key') })),
		currencyCode: group.getString('currency_code')
	};
}

/**
 * Validates a request body into an expense payload (see validateExpenseInput) or throws a 400.
 * The friendly forms are resolved against `group` first (bananasplit#65).
 */
function normalizeExpenseInput(app, group, body) {
	const friendly = resolveFriendlyBody(body, friendlyDirectory(app, group));
	if (friendly.errors) throw fieldErrors(friendly.errors);
	const { value, errors } = validateExpenseInput(friendly.body, today());
	if (errors) throw fieldErrors(errors);
	return value;
}

/**
 * Checks what the payload refers to: payer and paid-for participants in this group, an existing
 * category, and documents of this group that are unattached or already on this expense.
 * Returns the category id and the document records.
 */
function checkReferences(app, group, input, expense) {
	const errors = {};
	const participants = new Set(
		app
			.findRecordsByFilter('participants', 'group = {:g}', '', 0, 0, { g: group.id })
			.map((p) => p.id)
	);
	if (!participants.has(input.paidBy)) errors.paidBy = 'invalid';
	if (input.originalCurrency && input.originalCurrency === group.getString('currency_code')) {
		errors.originalCurrency = 'sameCurrency';
	}
	input.paidFor.forEach((row, i) => {
		if (!participants.has(row.participant)) errors[`paidFor.${i}.participant`] = 'invalid';
	});

	let categoryId;
	if (input.category) {
		categoryId = findOrNull(app, 'categories', input.category) ? input.category : '';
		if (!categoryId) errors.category = 'invalid';
	} else {
		categoryId = defaultCategoryId(app);
	}

	const documents = input.documents.map((id, i) => {
		const doc = findOrNull(app, 'expense_documents', id);
		const owner = doc ? doc.getString('expense') : '';
		if (
			!doc ||
			doc.getString('group') !== group.id ||
			(owner !== '' && (!expense || owner !== expense.id))
		) {
			errors[`documents.${i}`] = 'invalid';
		}
		return doc;
	});

	if (Object.keys(errors).length) throw fieldErrors(errors);
	return { categoryId, documents };
}

/**
 * Each participant's owed amount from the split engine, seeded with the expense id. Bounds are
 * validated before, so a SplitError here is still reported as a 400 rather than a 500.
 */
function owedAmounts(expenseId, input) {
	try {
		return checkedOwed(
			computeOwed({
				seed: expenseId,
				amount: input.amount,
				splitMode: input.splitMode,
				paidFor: input.paidFor
			}),
			input
		);
	} catch (err) {
		if (err instanceof SplitError) throw fieldErrors({ paidFor: 'invalid' });
		throw err;
	}
}

/** The owed amounts if they cover the expense exactly, whoever computed them. */
function checkedOwed(owed, input) {
	let sum = 0;
	owed.forEach((amount) => {
		if (!Number.isSafeInteger(amount) || Math.abs(amount) > MAX_AMOUNT_MINOR) {
			throw new InternalServerError('Split produced an out-of-range amount.');
		}
		sum += amount;
	});
	if (sum !== input.amount || owed.size !== input.paidFor.length) {
		throw new InternalServerError('Split amounts do not add up to the expense amount.');
	}
	return owed;
}

function setExpenseFields(expense, input, categoryId) {
	expense.set('expense_date', input.expenseDate);
	expense.set('title', input.title);
	expense.set('category', categoryId);
	expense.set('amount', input.amount);
	expense.set('original_amount', input.originalAmount === null ? 0 : input.originalAmount);
	expense.set('original_currency', input.originalCurrency);
	expense.set('conversion_rate', input.conversionRate === null ? 0 : input.conversionRate);
	expense.set('paid_by', input.paidBy);
	expense.set('is_reimbursement', input.isReimbursement);
	expense.set('split_mode', input.splitMode);
	expense.set('notes', input.notes);
	expense.set('recurrence_rule', input.recurrence ? input.recurrence.rule : 'NONE');
}

function writePaidFor(app, expense, input, suppliedOwed = null) {
	for (const row of app.findRecordsByFilter('expense_paid_for', 'expense = {:e}', '', 0, 0, {
		e: expense.id
	})) {
		app.delete(row);
	}
	const owed = suppliedOwed ? checkedOwed(suppliedOwed, input) : owedAmounts(expense.id, input);
	const collection = app.findCollectionByNameOrId('expense_paid_for');
	for (const row of input.paidFor) {
		const record = new Record(collection);
		record.set('expense', expense.id);
		record.set('participant', row.participant);
		record.set('shares', row.shares);
		record.set('amount', owed.get(row.participant));
		app.save(record);
	}
}

/** The participants an expense concerns: its payer and everyone it was for, as stored now. */
function involvedIn(app, expense, also = []) {
	const ids = new Set(also);
	ids.add(expense.getString('paid_by'));
	for (const row of app.findRecordsByFilter('expense_paid_for', 'expense = {:e}', '', 0, 0, {
		e: expense.id
	})) {
		ids.add(row.getString('participant'));
	}
	ids.delete('');
	return Array.from(ids);
}

/** Attaches `documents` to the expense and deletes (with their files) the ones no longer listed. */
function writeDocuments(app, expense, documents) {
	const keep = new Set(documents.map((d) => d.id));
	for (const doc of app.findRecordsByFilter('expense_documents', 'expense = {:e}', '', 0, 0, {
		e: expense.id
	})) {
		if (!keep.has(doc.id)) app.delete(doc);
	}
	for (const doc of documents) {
		if (doc.getString('expense') === expense.id) continue;
		doc.set('expense', expense.id);
		app.save(doc);
	}
}

function participantIdOf(app, group, userId) {
	const own = linkedParticipant(app, group, userId);
	return own ? own.id : '';
}

function externalKeyTaken(app, group, input) {
	if (!input.externalId) return false;
	try {
		app.findFirstRecordByFilter(
			'expenses',
			'group = {:g} && external_source = {:s} && external_id = {:i}',
			{ g: group.id, s: input.externalSource, i: input.externalId }
		);
		return true;
	} catch (_) {
		return false;
	}
}

/**
 * The record id a client chose for a new expense, or '' when it sent none. The split engine
 * breaks ties by expense id, so a client that minted the id before saving can show the exact
 * owed amounts the server will store, and a replayed create finds the expense it already made.
 */
function clientRecordId(body) {
	if (body.id === undefined || body.id === null || body.id === '') return '';
	if (typeof body.id !== 'string' || !CLIENT_ID_PATTERN.test(body.id)) {
		throw fieldErrors({ id: 'invalid' });
	}
	return body.id;
}

/** The revision a client based an update or delete on, or null when it sent none. */
function parseBaseRev(raw) {
	if (raw === undefined || raw === null || raw === '') return null;
	const rev = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
	if (!Number.isSafeInteger(rev) || rev < 1) throw fieldErrors({ baseRev: 'invalid' });
	return rev;
}

/**
 * Identifies one write: the revision it was based on and the normalised payload, with the rows
 * whose order carries no meaning sorted. Stored on the expense so the same write arriving twice
 * is recognised instead of conflicting with itself.
 */
function writeHash(baseRev, input) {
	const canonical = Object.assign({}, input, {
		paidFor: input.paidFor.slice().sort((a, b) => (a.participant < b.participant ? -1 : 1)),
		documents: input.documents.slice().sort()
	});
	return $security.sha256(`${baseRev}:${JSON.stringify(canonical)}`);
}

/**
 * Creates an expense with its paid-for rows (owed amounts from the split engine), documents,
 * recurrence and activity entry. `input` comes from normalizeExpenseInput.
 *
 * `extras` is for the Spliit import (bananasplit#45) only: `owed` stores these owed amounts
 * instead of the engine's, and `log: false` leaves out the per-expense activity entry because
 * the import writes one for the whole run.
 */
function createExpenseTx(app, group, user, input, id = '', extras = {}) {
	const hash = writeHash(0, input);
	if (id) {
		const existing = findOrNull(app, 'expenses', id);
		if (existing && isSoftDeleted(existing)) {
			throw new ApiError(409, 'An expense with this id was created and deleted.', {
				id: new ValidationError('deleted', 'deleted')
			});
		}
		if (existing) {
			// The same caller sending the same payload again is a replay: the answer is the expense.
			if (
				existing.getString('group') === group.id &&
				existing.getString('created_by') === user.id &&
				existing.getString('create_hash') === hash
			) {
				return existing;
			}
			throw new ApiError(409, 'An expense with this id already exists.', {
				id: new ValidationError('taken', 'taken')
			});
		}
		if (tombstoneExists(app, 'expenses', id, group.id)) {
			throw new ApiError(409, 'An expense with this id was created and deleted.', {
				id: new ValidationError('deleted', 'deleted')
			});
		}
	}

	const { categoryId, documents } = checkReferences(app, group, input, null);
	if (externalKeyTaken(app, group, input)) throw fieldErrors({ externalId: 'duplicate' });

	const expense = new Record(app.findCollectionByNameOrId('expenses'));
	if (id) expense.set('id', id);
	expense.set('group', group.id);
	expense.set('number', nextExpenseNumber(app, group.id));
	setExpenseFields(expense, input, categoryId);
	expense.set('created_by', user.id);
	expense.set('rev', 1);
	expense.set('create_hash', hash);
	expense.set('write_hash', hash);
	expense.set('external_id', input.externalId);
	expense.set('external_source', input.externalSource);
	app.save(expense);

	writePaidFor(app, expense, input, extras.owed || null);
	writeDocuments(app, expense, documents);
	applyRecurrence(app, { group, user, expense, recurrence: input.recurrence, previous: null });
	if (extras.log !== false) {
		logActivity(app, {
			groupId: group.id,
			userId: user.id,
			type: 'CREATE_EXPENSE',
			participantId: participantIdOf(app, group, user.id),
			expenseId: expense.id,
			data: input.title,
			involved: involvedIn(app, expense),
			reimbursement: expense.getBool('is_reimbursement')
		});
	}
	return expense;
}

/**
 * Replaces an expense's fields, paid-for rows and documents, keeping `created_by` and bumping
 * `rev`. External ids are set once: the payload may omit or repeat them, never change them.
 */
function updateExpenseTx(app, group, user, expense, input, baseRev = null) {
	const { categoryId, documents } = checkReferences(app, group, input, expense);
	const externalErrors = {};
	if (input.externalId && input.externalId !== expense.getString('external_id')) {
		externalErrors.externalId = 'immutable';
	}
	if (input.externalSource && input.externalSource !== expense.getString('external_source')) {
		externalErrors.externalSource = 'immutable';
	}
	if (Object.keys(externalErrors).length) throw fieldErrors(externalErrors);

	const previous = { expenseDate: expense.getString('expense_date') };
	const involvedBefore = involvedIn(app, expense);
	const before = snapshotExpense(app, expense);
	setExpenseFields(expense, input, categoryId);
	expense.set('write_hash', writeHash(baseRev === null ? expense.getInt('rev') : baseRev, input));
	expense.set('rev', expense.getInt('rev') + 1);
	app.save(expense);

	writePaidFor(app, expense, input);
	writeDocuments(app, expense, documents);
	applyRecurrence(app, { group, user, expense, recurrence: input.recurrence, previous });
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'UPDATE_EXPENSE',
		participantId: participantIdOf(app, group, user.id),
		expenseId: expense.id,
		data: input.title,
		involved: involvedIn(app, expense, involvedBefore),
		changes: diffExpense(app, before, snapshotExpense(app, expense)),
		reimbursement: expense.getBool('is_reimbursement')
	});
	return expense;
}

/**
 * Soft-deletes an expense (bananasplit#177): it is marked deleted, leaves balances at once and is
 * purged for good a grace period later (expense-deletion.js). Paid-for rows and documents stay
 * until then, so a restore brings it back whole.
 */
function deleteExpenseTx(app, group, user, expense) {
	onExpenseDeleting(app, user, expense);
	markDeleted(expense);
	expense.set('rev', expense.getInt('rev') + 1);
	app.save(expense);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'DELETE_EXPENSE',
		participantId: participantIdOf(app, group, user.id),
		expenseId: expense.id,
		data: expense.getString('title'),
		involved: involvedIn(app, expense),
		reimbursement: expense.getBool('is_reimbursement')
	});
}

function expiredError() {
	return new ApiError(409, 'This expense is past its removal date and cannot be restored.', {
		expense: new ValidationError('expired', 'expired')
	});
}

/**
 * Takes back a soft-deleted expense. Restoring a live one changes nothing, so a replay is
 * harmless. 409 `expense: expired` once its purge date has passed, whether or not the purge job
 * has run. Returns the expense.
 */
function restoreExpenseTx(app, group, user, expenseId, now = Date.now()) {
	const expense = findExpense(app, group, expenseId);
	if (!expense) {
		if (tombstoneExists(app, 'expenses', expenseId, group.id)) throw expiredError();
		throw new NotFoundError('Expense not found.');
	}
	if (!isSoftDeleted(expense)) return expense;
	if (purgeAtMs(expense) <= now) throw expiredError();

	clearDeleted(expense);
	expense.set('rev', expense.getInt('rev') + 1);
	app.save(expense);
	onExpenseRestored(app, expense);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'RESTORE_EXPENSE',
		participantId: participantIdOf(app, group, user.id),
		expenseId: expense.id,
		data: expense.getString('title'),
		involved: involvedIn(app, expense),
		reimbursement: expense.getBool('is_reimbursement')
	});
	return expense;
}

/** The expense in this group, or null (also for an expense of another group). */
function findExpense(app, group, expenseId) {
	const expense = findOrNull(app, 'expenses', expenseId);
	return expense && expense.getString('group') === group.id ? expense : null;
}

/**
 * Updates an expense, honouring `baseRev` (null = overwrite whatever is there). Returns
 * `{ status, expense }`: `updated`; `replayed` (this exact write already happened, so the current
 * expense is the answer); `stale` (someone changed it since `baseRev`, `expense` is theirs); or
 * `deleted` (it was deleted since the client loaded it; `expense` is the soft-deleted one while it
 * can still be restored, else null). A soft-deleted expense cannot be edited; without `baseRev` it
 * is a 404, as it was before deletions became soft.
 */
function updateWithBaseRev(app, group, user, expenseId, input, baseRev) {
	const expense = findExpense(app, group, expenseId);
	if (!expense) {
		if (baseRev !== null && tombstoneExists(app, 'expenses', expenseId, group.id)) {
			return { status: 'deleted', expense: null };
		}
		throw new NotFoundError('Expense not found.');
	}
	if (isSoftDeleted(expense)) {
		if (baseRev === null) throw new NotFoundError('Expense not found.');
		return { status: 'deleted', expense };
	}
	if (baseRev !== null && expense.getInt('rev') !== baseRev) {
		const replay = expense.getString('write_hash') === writeHash(baseRev, input);
		return { status: replay ? 'replayed' : 'stale', expense };
	}
	return { status: 'updated', expense: updateExpenseTx(app, group, user, expense, input, baseRev) };
}

/**
 * Deletes an expense. Returns `{ status, expense }`: `deleted`; `replayed` (already deleted or gone,
 * which is what the client wanted); or `stale` (edited since `baseRev`, nothing deleted, `expense` is the
 * current one).
 */
function deleteWithBaseRev(app, group, user, expenseId, baseRev) {
	const expense = findExpense(app, group, expenseId);
	if (!expense) {
		if (tombstoneExists(app, 'expenses', expenseId, group.id)) {
			return { status: 'replayed', expense: null };
		}
		throw new NotFoundError('Expense not found.');
	}
	if (isSoftDeleted(expense)) return { status: 'replayed', expense: null };
	if (baseRev !== null && expense.getInt('rev') !== baseRev) {
		return { status: 'stale', expense };
	}
	deleteExpenseTx(app, group, user, expense);
	return { status: 'deleted', expense: null };
}

/**
 * The 409 for an update or delete that lost against another write. Nothing was written, so it is
 * a plain response rather than an error that rolls back. It keeps PocketBase's error shape and
 * adds the server's current expense, so the client can show both sides.
 */
function conflictResponse(e, key, code, current) {
	const body = {
		status: 409,
		message: 'The expense changed on the server.',
		data: { [key]: { code, message: code } }
	};
	if (current) {
		const record = e.app.findRecordById('expenses', current.id);
		$apis.enrichRecord(e, record, ...RESPONSE_EXPANDS);
		body.current = record;
	}
	return e.json(409, body);
}

module.exports = {
	DOCUMENTS_EXPAND,
	PAID_FOR_EXPAND,
	RESPONSE_EXPANDS,
	clientRecordId,
	conflictResponse,
	createExpenseTx,
	deleteWithBaseRev,
	findExpense,
	friendlyDirectory,
	memberGroup,
	writableGroup,
	normalizeExpenseInput,
	participantIdOf,
	parseBaseRev,
	restoreExpenseTx,
	updateExpenseTx,
	updateWithBaseRev,
	writePaidFor
};
