/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Expense write routes (bananasplit#22), the only way to write expenses, their paid-for rows and
// attached documents. Verified members only; anyone else gets the 404 of a missing group. Each
// write is one transaction. Contract: docs/api.md.

routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/expenses',
	(e) => {
		const { jsonBody, requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const expenses = require(`${__hooks}/lib/expenses.js`);

		requireVerified(e);
		expenses.memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const body = jsonBody(e);
		const input = expenses.normalizeExpenseInput(body);
		const id = expenses.clientRecordId(body);
		const expense = transaction(e.app, (txApp) => {
			const group = expenses.memberGroup(txApp, e.request.pathValue('groupId'), e.auth.id);
			return expenses.createExpenseTx(txApp, group, e.auth, input, id);
		});

		const record = e.app.findRecordById('expenses', expense.id);
		$apis.enrichRecord(e, record, expenses.PAID_FOR_EXPAND);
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
		expenses.memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const input = expenses.normalizeExpenseInput(jsonBody(e));
		const expense = transaction(e.app, (txApp) => {
			const group = expenses.memberGroup(txApp, e.request.pathValue('groupId'), e.auth.id);
			const current = expenses.loadAndLockExpense(txApp, group, e.request.pathValue('expenseId'));
			return expenses.updateExpenseTx(txApp, group, e.auth, current, input);
		});

		const record = e.app.findRecordById('expenses', expense.id);
		$apis.enrichRecord(e, record, expenses.PAID_FOR_EXPAND);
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
		transaction(e.app, (txApp) => {
			const group = expenses.memberGroup(txApp, e.request.pathValue('groupId'), e.auth.id);
			const current = expenses.loadAndLockExpense(txApp, group, e.request.pathValue('expenseId'));
			expenses.deleteExpenseTx(txApp, group, e.auth, current);
		});
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);
