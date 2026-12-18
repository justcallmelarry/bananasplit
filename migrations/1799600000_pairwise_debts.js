/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Whether the group's suggested payments follow each pair's own debts instead of the fewest
// payments (bananasplit#170). Off (false) keeps the simplified suggestions every group had.
// Written through PUT .../pairwise-debts, so the generic API refuses a body with the field.

const GUARD = ' && @request.body.pairwise_debts:isset = false';

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.add(new BoolField({ name: 'pairwise_debts' }));
		for (const rule of ['createRule', 'updateRule']) {
			if (!groups[rule].includes('pairwise_debts')) groups[rule] += GUARD;
		}
		app.save(groups);
	},
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		groups.fields.removeByName('pairwise_debts');
		for (const rule of ['createRule', 'updateRule']) {
			if (groups[rule].endsWith(GUARD)) groups[rule] = groups[rule].slice(0, -GUARD.length);
		}
		app.save(groups);
	}
);
