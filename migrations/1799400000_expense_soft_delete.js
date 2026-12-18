/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Soft-deleted expenses (bananasplit#177). Deleting an expense sets `deleted_at` and `purge_at`
// (a grace period away) instead of removing it: it leaves balances and stats at once, stays
// visible and restorable, and the daily purge removes it for good after `purge_at`. Restoring is
// logged as RESTORE_EXPENSE.

const TYPES = ['RESTORE_EXPENSE'];

migrate(
	(app) => {
		const expenses = app.findCollectionByNameOrId('expenses');
		expenses.fields.add(new DateField({ name: 'deleted_at' }));
		expenses.fields.add(new DateField({ name: 'purge_at' }));
		expenses.addIndex('idx_expenses_purge_at', false, '`purge_at`', "`purge_at` != ''");
		app.save(expenses);

		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.concat(TYPES.filter((type) => !field.values.includes(type)));
		app.save(activities);
	},
	(app) => {
		// Without the fields these would come back as live expenses, so they go now.
		for (const expense of app.findRecordsByFilter('expenses', "deleted_at != ''")) {
			app.delete(expense);
		}
		const expenses = app.findCollectionByNameOrId('expenses');
		expenses.removeIndex('idx_expenses_purge_at');
		expenses.fields.removeByName('deleted_at');
		expenses.fields.removeByName('purge_at');
		app.save(expenses);

		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.filter((type) => !TYPES.includes(type));
		app.save(activities);
	}
);
