/// <reference path="../pocketbase/pb_data/types.d.ts" />

// A group scheduled for deletion is read-only (bananasplit#29): the owner can no longer edit it
// through the generic API either. The custom routes check `delete_at` themselves.

const SCHEDULED = " && delete_at = ''";

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		if (!groups.updateRule.endsWith(SCHEDULED)) groups.updateRule += SCHEDULED;
		app.save(groups);
	},
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		if (groups.updateRule.endsWith(SCHEDULED)) {
			groups.updateRule = groups.updateRule.slice(0, -SCHEDULED.length);
		}
		app.save(groups);
	}
);
