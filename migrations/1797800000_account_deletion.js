/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Deleting an account only schedules it (bananasplit#103): `delete_at` is a grace period away, the
// account cannot sign in until it is restored, and a daily job removes it afterwards. Only the
// routes in hooks/account.pb.js set the date, so the collection API refuses to write it.
const GUARD = ' && @request.body.delete_at:isset = false';

migrate(
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.fields.add(new DateField({ name: 'delete_at', hidden: true }));
		if (!users.updateRule.endsWith(GUARD)) users.updateRule += GUARD;
		app.save(users);
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.fields.removeByName('delete_at');
		if (users.updateRule.endsWith(GUARD)) {
			users.updateRule = users.updateRule.slice(0, -GUARD.length);
		}
		app.save(users);
	}
);
