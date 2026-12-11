/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Member events in the activity log (bananasplit#34).

const MEMBER_TYPES = ['MEMBER_JOINED', 'MEMBER_LEFT', 'MEMBER_REMOVED', 'OWNERSHIP_TRANSFERRED'];

migrate(
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.concat(MEMBER_TYPES.filter((type) => !field.values.includes(type)));
		app.save(activities);
	},
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.filter((type) => !MEMBER_TYPES.includes(type));
		app.save(activities);
	}
);
