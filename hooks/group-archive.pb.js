/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Archive a finished group (bananasplit#113). Owner only, verified accounts, a stranger gets 404
// and a group scheduled for deletion 423. Contract: docs/api.md.

// Answers { archivedAt }. Archiving an archived group keeps its first date.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/archive',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { archiveGroup } = require(`${__hooks}/lib/group-archive.js`);

		requireVerified(e);
		const found = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const archivedAt = transaction(e.app, (txApp) =>
			archiveGroup(txApp, txApp.findRecordById('groups', found.id), e.auth)
		);
		return e.json(200, { archivedAt });
	},
	$apis.requireAuth('users')
);

// Answers 204; a group that is not archived stays as it is.
routerAdd(
	'DELETE',
	'/api/bananasplit/groups/{groupId}/archive',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { unarchiveGroup } = require(`${__hooks}/lib/group-archive.js`);

		requireVerified(e);
		const found = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		transaction(e.app, (txApp) =>
			unarchiveGroup(txApp, txApp.findRecordById('groups', found.id), e.auth)
		);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);
