/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Scheduled group deletion (bananasplit#29). The owner schedules a deletion, which only sets
// `delete_at` a grace period away (the group turns read-only), and can restore it until then. The
// purge job below removes groups whose date has passed. Contract: docs/api.md.

// Owner only; 403 when ENABLE_GROUP_DELETION is off. Responds { deleteAt }.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/delete',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
		const { scheduleByOwner } = require(`${__hooks}/lib/group-deletion.js`);

		requireVerified(e);
		const found = memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const deleteAt = transaction(e.app, (txApp) =>
			scheduleByOwner(txApp, txApp.findRecordById('groups', found.id), e.auth)
		);
		return e.json(200, { deleteAt });
	},
	$apis.requireAuth('users')
);

// Owner only. 409 `group: expired` after the date, whether or not the purge has run. Works with
// the feature turned off. Answers 204; restoring a group that is not scheduled changes nothing.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/restore',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
		const { restoreGroup } = require(`${__hooks}/lib/group-deletion.js`);

		requireVerified(e);
		const found = memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		transaction(e.app, (txApp) =>
			restoreGroup(txApp, txApp.findRecordById('groups', found.id), e.auth)
		);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

cronAdd('purgeDeletedGroups', '17 3 * * *', () => {
	const { purgeDeletedGroups } = require(`${__hooks}/lib/group-deletion.js`);
	purgeDeletedGroups($app);
});
