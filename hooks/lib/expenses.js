/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Expense writes shared by the expense routes (bananasplit#22) and, later, the batch route and the
// Spliit import (bananasplit#64, #45). Every *Tx function expects to run inside one transaction
// (`transaction()` in http.js) and throws an ApiError to abort it.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { defaultCategoryId } = require(`${__hooks}/lib/categories.js`);
const { fieldErrors } = require(`${__hooks}/lib/http.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);
const { computeOwed, SplitError } = require(`${__hooks}/lib/splits.js`);
const { MAX_AMOUNT_MINOR, validateExpenseInput } = require(`${__hooks}/lib/validation.js`);

const PAID_FOR_EXPAND = 'expense_paid_for_via_expense';

const CLIENT_ID_PATTERN = /^[a-z0-9]{15}$/;

/** Today in the server's timezone (`TZ`): expense dates are shown as stored, never converted. */
function today() {
	const now = new Date();
	const pad = (n) => String(n).padStart(2, '0');
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function findOrNull(app, collection, id) {
	try {
		return app.findRecordById(collection, id);
	} catch (_) {
		return null;
	}
}

/** The group, if `userId` is a member; otherwise the same 404 as for a group that doesn't exist. */
function memberGroup(app, groupId, userId) {
	const group = findOrNull(app, 'groups', groupId);
	if (!group || !group.getStringSlice('members').includes(userId)) {
		throw new NotFoundError('Group not found.');
	}
	return group;
}

/**
 * The expense to update or delete, read inside the write transaction (SQLite serialises writers,
 * so nothing changes it until commit). The sync protocol (bananasplit#55) adds its `baseRev`
 * check here.
 */
function loadAndLockExpense(app, group, expenseId) {
	const expense = findOrNull(app, 'expenses', expenseId);
	if (!expense || expense.getString('group') !== group.id) {
		throw new NotFoundError('Expense not found.');
	}
	return expense;
}

/** Validates a request body into an expense payload (see validateExpenseInput) or throws a 400. */
function normalizeExpenseInput(body) {
	const { value, errors } = validateExpenseInput(body, today());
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
	let owed;
	try {
		owed = computeOwed({
			seed: expenseId,
			amount: input.amount,
			splitMode: input.splitMode,
			paidFor: input.paidFor
		});
	} catch (err) {
		if (err instanceof SplitError) throw fieldErrors({ paidFor: 'invalid' });
		throw err;
	}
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

function writePaidFor(app, expense, input) {
	for (const row of app.findRecordsByFilter('expense_paid_for', 'expense = {:e}', '', 0, 0, {
		e: expense.id
	})) {
		app.delete(row);
	}
	const owed = owedAmounts(expense.id, input);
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

/**
 * Extension point for recurring series (bananasplit#39): creating, changing or ending the series
 * behind an expense. Until then only `recurrence_rule` is stored and no occurrences are created.
 */
function applyRecurrence(_app, _context) {}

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
 * owed amounts the server will store. Replaying a create is bananasplit#55's job: a taken id is
 * a 409 for now.
 */
function clientRecordId(body) {
	if (body.id === undefined || body.id === null || body.id === '') return '';
	if (typeof body.id !== 'string' || !CLIENT_ID_PATTERN.test(body.id)) {
		throw fieldErrors({ id: 'invalid' });
	}
	return body.id;
}

/**
 * Creates an expense with its paid-for rows (owed amounts from the split engine), documents,
 * recurrence and activity entry. `input` comes from normalizeExpenseInput.
 */
function createExpenseTx(app, group, user, input, id = '') {
	const { categoryId, documents } = checkReferences(app, group, input, null);
	if (externalKeyTaken(app, group, input)) throw fieldErrors({ externalId: 'duplicate' });

	if (id && findOrNull(app, 'expenses', id)) {
		throw new ApiError(409, 'An expense with this id already exists.', {
			id: new ValidationError('taken', 'taken')
		});
	}
	const expense = new Record(app.findCollectionByNameOrId('expenses'));
	if (id) expense.set('id', id);
	expense.set('group', group.id);
	setExpenseFields(expense, input, categoryId);
	expense.set('created_by', user.id);
	expense.set('rev', 1);
	expense.set('external_id', input.externalId);
	expense.set('external_source', input.externalSource);
	app.save(expense);

	writePaidFor(app, expense, input);
	writeDocuments(app, expense, documents);
	applyRecurrence(app, { group, user, expense, recurrence: input.recurrence, previous: null });
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'CREATE_EXPENSE',
		participantId: participantIdOf(app, group, user.id),
		expenseId: expense.id,
		data: input.title
	});
	return expense;
}

/**
 * Replaces an expense's fields, paid-for rows and documents, keeping `created_by` and bumping
 * `rev`. External ids are set once: the payload may omit or repeat them, never change them.
 */
function updateExpenseTx(app, group, user, expense, input) {
	const { categoryId, documents } = checkReferences(app, group, input, expense);
	const externalErrors = {};
	if (input.externalId && input.externalId !== expense.getString('external_id')) {
		externalErrors.externalId = 'immutable';
	}
	if (input.externalSource && input.externalSource !== expense.getString('external_source')) {
		externalErrors.externalSource = 'immutable';
	}
	if (Object.keys(externalErrors).length) throw fieldErrors(externalErrors);

	const previous = { recurrenceRule: expense.getString('recurrence_rule') };
	setExpenseFields(expense, input, categoryId);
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
		data: input.title
	});
	return expense;
}

/** Deletes an expense; paid-for rows and documents (and their files) go with it by cascade. */
function deleteExpenseTx(app, group, user, expense) {
	const title = expense.getString('title');
	app.delete(expense);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'DELETE_EXPENSE',
		participantId: participantIdOf(app, group, user.id),
		expenseId: expense.id,
		data: title
	});
}

module.exports = {
	PAID_FOR_EXPAND,
	clientRecordId,
	createExpenseTx,
	deleteExpenseTx,
	loadAndLockExpense,
	memberGroup,
	normalizeExpenseInput,
	updateExpenseTx
};
