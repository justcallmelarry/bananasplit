/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Expense routes (bananasplit#22), the only way to write expenses, their paid-for rows and
// attached documents, and the list for scripts (bananasplit#162). A delete is soft (bananasplit#177):
// the expense stays restorable until the daily purge below removes it. Verified members only; anyone
// else gets the 404 of a missing group. Each write is one transaction and safe to send twice
// (bananasplit#55). Contract: docs/api.md.

routerAdd(
	'GET',
	'/api/bananasplit/groups/{groupId}/expenses',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const expenses = require(`${__hooks}/lib/expenses.js`);
		const { listExpenses, parseListQuery } = require(`${__hooks}/lib/expense-list.js`);

		requireVerified(e);
		const group = expenses.memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const filters = parseListQuery(e.app, group, e.request.url.query());
		const { page, nextCursor } = listExpenses(e.app, group, filters);
		$apis.enrichRecords(e, page, ...expenses.RESPONSE_EXPANDS);
		return e.json(200, { items: page, nextCursor });
	},
	$apis.requireAuth('users')
);

routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/expenses',
	(e) => {
		const { jsonBody, requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const expenses = require(`${__hooks}/lib/expenses.js`);

		requireVerified(e);
		const group = expenses.writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const body = jsonBody(e);
		const input = expenses.normalizeExpenseInput(e.app, group, body);
		const id = expenses.clientRecordId(body);

		// With an external id the create is idempotent and answers with an envelope
		// (bananasplit#64, docs/api.md); without one it answers with the bare expense.
		if (input.externalId) {
			const external = require(`${__hooks}/lib/external.js`);
			const outcome = external.keyedCreate(e.app, group, e.auth, input, id, {
				onConflict: external.parseOnConflict(body.onConflict),
				recreateDeleted: external.parseFlag(body, 'recreateDeleted')
			});
			return external.respond(e, outcome);
		}

		const expense = transaction(e.app, (txApp) => {
			const fresh = expenses.writableGroup(txApp, group.id, e.auth.id);
			return expenses.createExpenseTx(txApp, fresh, e.auth, input, id);
		});

		const record = e.app.findRecordById('expenses', expense.id);
		$apis.enrichRecord(e, record, ...expenses.RESPONSE_EXPANDS);
		return e.json(200, record);
	},
	$apis.requireAuth('users')
);

routerAdd(
	'PUT',
	'/api/bananasplit/groups/{groupId}/expenses/{expenseId}',
	(e) => {
		const { jsonBody, requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const expenses = require(`${__hooks}/lib/expenses.js`);

		requireVerified(e);
		const found = expenses.writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const body = jsonBody(e);
		const input = expenses.normalizeExpenseInput(e.app, found, body);
		const baseRev = expenses.parseBaseRev(body.baseRev);
		const outcome = transaction(e.app, (txApp) => {
			const group = expenses.writableGroup(txApp, e.request.pathValue('groupId'), e.auth.id);
			return expenses.updateWithBaseRev(
				txApp,
				group,
				e.auth,
				e.request.pathValue('expenseId'),
				input,
				baseRev
			);
		});

		if (outcome.status === 'stale')
			return expenses.conflictResponse(e, 'baseRev', 'stale', outcome.expense);
		if (outcome.status === 'deleted')
			return expenses.conflictResponse(e, 'expense', 'deleted', outcome.expense);
		const record = e.app.findRecordById('expenses', outcome.expense.id);
		$apis.enrichRecord(e, record, ...expenses.RESPONSE_EXPANDS);
		return e.json(200, record);
	},
	$apis.requireAuth('users')
);

routerAdd(
	'DELETE',
	'/api/bananasplit/groups/{groupId}/expenses/{expenseId}',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const expenses = require(`${__hooks}/lib/expenses.js`);

		requireVerified(e);
		expenses.writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const baseRev = expenses.parseBaseRev(e.request.url.query().get('baseRev'));
		const outcome = transaction(e.app, (txApp) => {
			const group = expenses.writableGroup(txApp, e.request.pathValue('groupId'), e.auth.id);
			return expenses.deleteWithBaseRev(
				txApp,
				group,
				e.auth,
				e.request.pathValue('expenseId'),
				baseRev
			);
		});

		if (outcome.status === 'stale')
			return expenses.conflictResponse(e, 'baseRev', 'stale', outcome.expense);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Any member; 409 `expense: expired` past the purge date. Answers the expense; restoring a live
// one changes nothing.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/expenses/{expenseId}/restore',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const expenses = require(`${__hooks}/lib/expenses.js`);

		requireVerified(e);
		expenses.writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const expense = transaction(e.app, (txApp) => {
			const group = expenses.writableGroup(txApp, e.request.pathValue('groupId'), e.auth.id);
			return expenses.restoreExpenseTx(txApp, group, e.auth, e.request.pathValue('expenseId'));
		});
		const record = e.app.findRecordById('expenses', expense.id);
		$apis.enrichRecord(e, record, ...expenses.RESPONSE_EXPANDS);
		return e.json(200, record);
	},
	$apis.requireAuth('users')
);

cronAdd('purgeDeletedExpenses', '23 3 * * *', () => {
	const { purgeDeletedExpenses } = require(`${__hooks}/lib/expense-deletion.js`);
	purgeDeletedExpenses($app);
});
