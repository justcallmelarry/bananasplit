/// <reference path="../pocketbase/pb_data/types.d.ts" />

// External ids (bananasplit#64): lookup by the integrator's own identifier and the batch create.
// Idempotent single create lives in expenses.pb.js. Logic in hooks/lib/external.js; contract in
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

// Bulk lookup: { items: [{ source?, externalId }] } -> each as exists | deleted | unknown.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/expenses/lookup',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);
		const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
		const external = require(`${__hooks}/lib/external.js`);

		requireVerified(e);
		const group = memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const body = jsonBody(e);
		if (!Array.isArray(body.items) || body.items.length === 0) {
			throw fieldErrors({ items: 'invalid' });
		}
		if (body.items.length > external.MAX_LOOKUP_ITEMS) throw fieldErrors({ items: 'tooMany' });

		const errors = {};
		const keys = body.items.map((item, i) => {
			const parsed =
				item && typeof item === 'object'
					? external.parseKey(item.source, item.externalId, `items.${i}.`)
					: { key: null, errors: { [`items.${i}`]: 'invalid' } };
			Object.assign(errors, parsed.errors);
			return parsed.key;
		});
		if (Object.keys(errors).length) throw fieldErrors(errors);

		const items = keys.map((key) => {
			const found = external.lookupKey(e.app, group, key.source, key.externalId);
			const item = { source: key.source, externalId: key.externalId, status: found.status };
			if (found.status === 'exists') {
				item.expenseId = found.expense.id;
				item.rev = found.expense.getInt('rev');
			} else if (found.status === 'deleted') {
				item.expenseId = found.tombstone.getString('record_id');
				item.deletedAt = found.tombstone.getString('deleted_at');
			}
			return item;
		});
		return e.json(200, { items });
	},
	$apis.requireAuth('users')
);

// Batch create: each item is the single-create payload with a required externalId. Not atomic by
// default, so valid items are kept and the whole call can simply be re-run.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/expenses/batch',
	(e) => {
		const { jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);
		const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
		const external = require(`${__hooks}/lib/external.js`);

		requireVerified(e);
		const group = memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		external.throttleBatch(e.app, e.auth.id);
		const result = external.runBatch(e.app, group, e.auth, jsonBody(e));
		return e.json(result.committed ? 200 : 400, result);
	},
	$apis.requireAuth('users')
);
