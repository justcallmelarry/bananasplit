/// <reference path="../pocketbase/pb_data/types.d.ts" />

// A participant who is no longer part of the group's future expenses (bananasplit#151). Their
// history, balance and the expenses that name them stay; only new expenses leave them out.
// Written through the participant routes, never the generic API (participants have no client
// write rules).

migrate(
	(app) => {
		const participants = app.findCollectionByNameOrId('participants');
		participants.fields.add(new BoolField({ name: 'inactive' }));
		app.save(participants);
	},
	(app) => {
		const participants = app.findCollectionByNameOrId('participants');
		participants.fields.removeByName('inactive');
		app.save(participants);
	}
);
