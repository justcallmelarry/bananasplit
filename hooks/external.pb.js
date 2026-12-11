/// <reference path="../pocketbase/pb_data/types.d.ts" />

// External ids (bananasplit#64): lookup by the integrator's own identifier. The idempotent create
// lives in expenses.pb.js. Logic in hooks/lib/external.js; contract in
// docs/api.md.

// "Was this created before?": 200 with the expense, 404, or 410 when it was created and deleted.
routerAdd(
	'GET',
	'/api/bananasplit/groups/{groupId}/expenses/by-external-id/{externalId}',
	(e) => {
		const { fieldErrors, requireVerified } = require(`${__hooks}/lib/http.js`);
		const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
		const external = require(`${__hooks}/lib/external.js`);

		requireVerified(e);
		const group = memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const { key, errors } = external.parseKey(
			e.request.url.query().get('source'),
			e.request.pathValue('externalId')
		);
		if (Object.keys(errors).length) throw fieldErrors(errors);

		const found = external.lookupKey(e.app, group, key.source, key.externalId);
		if (found.status === 'exists') return e.json(200, external.enriched(e, found.expense));
		if (found.status === 'deleted') {
			return e.json(410, {
				status: 'deleted',
				deletedAt: found.tombstone.getString('deleted_at'),
				expenseId: found.tombstone.getString('record_id')
			});
		}
		throw new NotFoundError('No expense has this external id.');
	},
	$apis.requireAuth('users')
);
