/// <reference path="../pocketbase/pb_data/types.d.ts" />

// How a user writes dates (bananasplit#125): a short, digits-only form and a long one with the
// month as a word. Empty follows the regional format.

migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.fields.add(
			new SelectField({
				name: 'date_short',
				values: ['iso', 'dmy', 'mdy', 'dmy-dot'],
				maxSelect: 1
			}),
			new SelectField({ name: 'date_long', values: ['iso', 'dmy', 'mdy'], maxSelect: 1 })
		);
		app.save(users);
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.fields.removeByName('date_short');
		users.fields.removeByName('date_long');
		app.save(users);
	}
);
