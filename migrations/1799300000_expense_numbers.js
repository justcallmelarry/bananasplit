/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Numbered expenses (bananasplit#192, bananasplit#176). Each expense gets a per-group `number`
// from the group's counter `last_expense_number`, raised in the create's transaction
// (hooks/lib/expense-numbers.js), so a deleted number is never handed out again. Activities about
// an expense keep its number as `expense_number`, which still reads once the expense is gone.
// Existing expenses are numbered per group by creation time.

const GUARD = ' && @request.body.last_expense_number:isset = false';

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.add(
			new NumberField({ name: 'last_expense_number', onlyInt: true, min: 0, hidden: true })
		);
		for (const rule of ['createRule', 'updateRule']) {
			if (!groups[rule].includes('last_expense_number')) groups[rule] += GUARD;
		}
		app.save(groups);

		const expenses = app.findCollectionByNameOrId('expenses');
		expenses.fields.add(new NumberField({ name: 'number', onlyInt: true, min: 0 }));
		expenses.addIndex('idx_expenses_group_number', true, '`group`, `number`', '`number` > 0');
		app.save(expenses);

		const activities = app.findCollectionByNameOrId('activities');
		activities.fields.add(new NumberField({ name: 'expense_number', onlyInt: true, min: 0 }));
		app.save(activities);

		const db = app.db();
		db.newQuery(
			`UPDATE expenses SET number = (
			   SELECT n FROM (
			     SELECT id, ROW_NUMBER() OVER (PARTITION BY "group" ORDER BY created, expense_date, id) AS n
			     FROM expenses
			   ) AS numbered WHERE numbered.id = expenses.id
			 )`
		).execute();
		db.newQuery(
			`UPDATE groups SET last_expense_number =
			   COALESCE((SELECT MAX(number) FROM expenses WHERE expenses."group" = groups.id), 0)`
		).execute();
		db.newQuery(
			`UPDATE activities SET expense_number =
			   COALESCE((SELECT number FROM expenses WHERE expenses.id = activities.expense), 0)
			 WHERE expense != ''`
		).execute();
	},
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		activities.fields.removeByName('expense_number');
		app.save(activities);

		const expenses = app.findCollectionByNameOrId('expenses');
		expenses.removeIndex('idx_expenses_group_number');
		expenses.fields.removeByName('number');
		app.save(expenses);

		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.removeByName('last_expense_number');
		for (const rule of ['createRule', 'updateRule']) {
			if (groups[rule].endsWith(GUARD)) groups[rule] = groups[rule].slice(0, -GUARD.length);
		}
		app.save(groups);
	}
);
