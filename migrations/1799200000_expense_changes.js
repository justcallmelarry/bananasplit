/// <reference path="../pocketbase/pb_data/types.d.ts" />

// An expense edit's activity keeps what it changed (bananasplit#174): a list of fields with the
// old and new value, written by hooks/lib/expense-changes.js. Earlier edits have none.

migrate(
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		activities.fields.add(new JSONField({ name: 'changes', maxSize: 200000 }));
		app.save(activities);
	},
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		activities.fields.removeByName('changes');
		app.save(activities);
	}
);
