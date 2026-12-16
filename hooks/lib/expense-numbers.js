/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Per-group expense numbers (bananasplit#192). The counter lives on the group and only goes up,
// so a deleted expense's number is never reused and "#12" in the activity log means one expense.
// It is raised by SQL rather than by saving the group: a save would bump the group's `rev` and
// `updated` and send it to every member's device on each new expense. Run inside the create's
// transaction; SQLite serialises writers, so two creates never get the same number, and a create
// that fails rolls the counter back with it. The highest stored number is a floor, in case a group
// record read before the raise is saved afterwards and writes the old counter back.

/** Raises the group's counter and returns the new number. */
function nextExpenseNumber(app, groupId) {
	app
		.db()
		.newQuery(
			`UPDATE groups SET last_expense_number = MAX(
			   last_expense_number,
			   COALESCE((SELECT MAX(number) FROM expenses WHERE expenses."group" = {:id}), 0)
			 ) + 1
			 WHERE id = {:id}`
		)
		.bind({ id: groupId })
		.execute();
	const row = new DynamicModel({ n: 0 });
	app
		.db()
		.newQuery('SELECT last_expense_number AS n FROM groups WHERE id = {:id}')
		.bind({ id: groupId })
		.one(row);
	return row.n;
}

module.exports = { nextExpenseNumber };
