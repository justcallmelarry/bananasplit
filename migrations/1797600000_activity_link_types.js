/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Participant link and unlink, and a new invite link, in the activity log (bananasplit#77).

const TYPES = ['PARTICIPANT_LINKED', 'PARTICIPANT_UNLINKED', 'INVITE_REGENERATED'];

migrate(
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.concat(TYPES.filter((type) => !field.values.includes(type)));
		app.save(activities);
	},
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.filter((type) => !TYPES.includes(type));
		app.save(activities);
	}
);
