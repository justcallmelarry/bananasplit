/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The actor's name, kept on the row (bananasplit#76). `participant` clears when that participant
// is deleted, and clients cannot read other users' names, so without a copy the activity page
// would say "Someone" for everything a removed person did.

migrate(
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		if (!activities.fields.getByName('actor_name')) {
			activities.fields.add(new TextField({ name: 'actor_name', max: 255 }));
			app.save(activities);
		}

		// Rows whose participant is already gone stay nameless: an account name is not the name the
		// group knew the person by, so it is not used as a stand-in here.
		app
			.db()
			.newQuery(
				`UPDATE activities
				 SET actor_name = COALESCE((SELECT name FROM participants WHERE participants.id = activities.participant), '')
				 WHERE participant != '' AND COALESCE(actor_name, '') = ''`
			)
			.execute();
	},
	(app) => {
		const activities = app.findCollectionByNameOrId('activities');
		if (activities.fields.getByName('actor_name')) {
			activities.fields.removeByName('actor_name');
			app.save(activities);
		}
	}
);
