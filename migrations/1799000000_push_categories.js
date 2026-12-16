/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Notifications by category, per group (bananasplit#159), instead of the one `muted` switch.
// Each field holds the change from the default, like `category_suggestions_off`, so a member with
// no preferences row gets the defaults: everything on except other people's reimbursements, whose
// field therefore holds the on state. A muted group turns into every category off.
//
// An activity about an expense keeps who it involved (the payer and the split, before and after an
// edit) and whether it was a reimbursement, because a deleted expense is gone by the time the
// notification is written.

const OFF_FIELDS = [
	'push_expenses_mine_off',
	'push_expenses_others_off',
	'push_reimbursements_mine_off',
	'push_members_off'
];

migrate(
	(app) => {
		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		for (const name of OFF_FIELDS) prefs.fields.add(new BoolField({ name }));
		prefs.fields.add(new BoolField({ name: 'push_reimbursements_others_on' }));
		app.save(prefs);
		app
			.db()
			.newQuery(
				`UPDATE user_group_prefs SET ${OFF_FIELDS.map((f) => `${f} = TRUE`).join(', ')} WHERE muted = TRUE`
			)
			.execute();
		prefs.fields.removeByName('muted');
		app.save(prefs);

		const activities = app.findCollectionByNameOrId('activities');
		activities.fields.add(new JSONField({ name: 'involved', maxSize: 20000 }));
		activities.fields.add(new BoolField({ name: 'reimbursement' }));
		app.save(activities);
	},
	(app) => {
		const prefs = app.findCollectionByNameOrId('user_group_prefs');
		prefs.fields.add(new BoolField({ name: 'muted' }));
		app.save(prefs);
		app
			.db()
			.newQuery(
				`UPDATE user_group_prefs SET muted = TRUE WHERE ${OFF_FIELDS.map((f) => `${f} = TRUE`).join(' AND ')} AND push_reimbursements_others_on = FALSE`
			)
			.execute();
		for (const name of OFF_FIELDS) prefs.fields.removeByName(name);
		prefs.fields.removeByName('push_reimbursements_others_on');
		app.save(prefs);

		const activities = app.findCollectionByNameOrId('activities');
		activities.fields.removeByName('involved');
		activities.fields.removeByName('reimbursement');
		app.save(activities);
	}
);
