/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Archiving a group (bananasplit#113): `archived_at` marks a finished group the owner keeps
// without deleting it. Only the owner's routes in hooks/group-archive.pb.js set or clear it, so
// the generic API refuses a body with it, and the activity log learns the two new events.

const TYPES = ['ARCHIVE_GROUP', 'UNARCHIVE_GROUP'];
const GUARD = ' && @request.body.archived_at:isset = false';

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.add(new DateField({ name: 'archived_at' }));
		for (const rule of ['createRule', 'updateRule']) {
			if (!groups[rule].includes('archived_at')) groups[rule] += GUARD;
		}
		app.save(groups);

		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.concat(TYPES.filter((type) => !field.values.includes(type)));
		app.save(activities);
	},
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.removeByName('archived_at');
		for (const rule of ['createRule', 'updateRule']) {
			if (groups[rule].endsWith(GUARD)) groups[rule] = groups[rule].slice(0, -GUARD.length);
		}
		app.save(groups);

		const activities = app.findCollectionByNameOrId('activities');
		const field = activities.fields.getByName('activity_type');
		field.values = field.values.filter((type) => !TYPES.includes(type));
		app.save(activities);
	}
);
