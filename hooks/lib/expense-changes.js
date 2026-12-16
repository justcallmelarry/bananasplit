/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// What an edit changed (bananasplit#174), stored on its UPDATE_EXPENSE activity as `changes`. Values
// stay raw (minor units, rule names) so each reader sees them in their own language and currency
// display; people and categories carry their name as it was, for when they are gone. Notes are
// only marked as changed: the log must not keep a copy of text someone removed.

function rowsOf(app, collection, expenseId) {
	return app.findRecordsByFilter(collection, 'expense = {:e}', '', 0, 0, { e: expenseId });
}

/** The parts of an expense an edit can change, read from the database. */
function snapshotExpense(app, expense) {
	const originalAmount = expense.getInt('original_amount');
	return {
		title: expense.getString('title'),
		expenseDate: expense.getString('expense_date'),
		amount: expense.getInt('amount'),
		original: originalAmount
			? { amount: originalAmount, currency: expense.getString('original_currency') }
			: null,
		conversionRate: expense.getFloat('conversion_rate') || null,
		category: expense.getString('category'),
		paidBy: expense.getString('paid_by'),
		isReimbursement: expense.getBool('is_reimbursement'),
		splitMode: expense.getString('split_mode'),
		recurrence: expense.getString('recurrence_rule') || 'NONE',
		notes: expense.getString('notes'),
		paidFor: rowsOf(app, 'expense_paid_for', expense.id).map((row) => ({
			participant: row.getString('participant'),
			shares: row.getInt('shares'),
			amount: row.getInt('amount')
		})),
		documents: rowsOf(app, 'expense_documents', expense.id).map((doc) => doc.id)
	};
}

function person(app, id) {
	let name = '';
	try {
		name = app.findRecordById('participants', id).getString('name');
	} catch (_) {
		name = '';
	}
	return { id, name };
}

function category(app, id) {
	if (!id) return null;
	try {
		const record = app.findRecordById('categories', id);
		return { key: record.getString('key'), name: record.getString('name') };
	} catch (_) {
		return null;
	}
}

/**
 * Who was added to or removed from the split and whose owed amount changed. Left out when only the
 * total changed: the same people with the same shares and mode just scale with it.
 */
function paidForChange(app, before, after) {
	const was = new Map(before.paidFor.map((row) => [row.participant, row]));
	const now = new Map(after.paidFor.map((row) => [row.participant, row]));
	const sameSplit =
		before.splitMode === after.splitMode &&
		was.size === now.size &&
		[...now].every(([id, row]) => was.has(id) && was.get(id).shares === row.shares);
	if (sameSplit) return null;

	const added = [];
	const removed = [];
	const changed = [];
	for (const [id, row] of now) {
		const old = was.get(id);
		if (!old) added.push(Object.assign(person(app, id), { amount: row.amount }));
		else if (old.amount !== row.amount) {
			changed.push(Object.assign(person(app, id), { from: old.amount, to: row.amount }));
		}
	}
	for (const [id, row] of was) {
		if (!now.has(id)) removed.push(Object.assign(person(app, id), { amount: row.amount }));
	}
	if (!added.length && !removed.length && !changed.length) return null;
	return { field: 'paidFor', added, removed, changed };
}

/** The changes from one snapshot to the next, in the order the expense page shows its fields. */
function diffExpense(app, before, after) {
	const changes = [];
	const simple = (field) => {
		if (before[field] !== after[field]) {
			changes.push({ field, from: before[field], to: after[field] });
		}
	};
	simple('title');
	simple('expenseDate');
	simple('amount');
	if (JSON.stringify(before.original) !== JSON.stringify(after.original)) {
		changes.push({ field: 'original', from: before.original, to: after.original });
	}
	simple('conversionRate');
	if (before.category !== after.category) {
		changes.push({
			field: 'category',
			from: category(app, before.category),
			to: category(app, after.category)
		});
	}
	if (before.paidBy !== after.paidBy) {
		changes.push({
			field: 'paidBy',
			from: person(app, before.paidBy),
			to: person(app, after.paidBy)
		});
	}
	simple('isReimbursement');
	simple('splitMode');
	const split = paidForChange(app, before, after);
	if (split) changes.push(split);
	simple('recurrence');
	if (before.notes !== after.notes) changes.push({ field: 'notes' });
	const kept = new Set(before.documents);
	const added = after.documents.filter((id) => !kept.has(id)).length;
	const removed = before.documents.length - (after.documents.length - added);
	if (added || removed) changes.push({ field: 'documents', added, removed });
	return changes;
}

module.exports = { diffExpense, snapshotExpense };
