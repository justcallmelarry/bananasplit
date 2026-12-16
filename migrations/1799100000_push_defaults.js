/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Notification defaults on the account (bananasplit#159): the same five fields as a group's
// preferences, holding the change from the built-in default. A group follows them until
// `push_custom` gives it its own set; a group whose fields were already changed (a group muted
// before 1799000000) keeps them as its own.

const FIELDS = [
	'push_expenses_mine_off',
	'push_expenses_others_off',
	'push_reimbursements_mine_off',
	'push_members_off',
	'push_reimbursements_others_on'
];

migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		for (const name of FIELDS) users.fields.add(new BoolField({ name }));
		app.save(users);

		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.add(new BoolField({ name: 'push_custom' }));
		app.save(prefs);
		app
			.db()
			.newQuery(
				`UPDATE user_group_prefs SET push_custom = TRUE WHERE ${FIELDS.map((f) => `${f} = TRUE`).join(' OR ')}`
			)
			.execute();
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		for (const name of FIELDS) users.fields.removeByName(name);
		app.save(users);

		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.removeByName('push_custom');
		app.save(prefs);
	}
);
