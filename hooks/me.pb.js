/// <reference path="../pocketbase/pb_data/types.d.ts" />

// GET /api/bananasplit/me (bananasplit#65): one call that gives a script the ids it needs.
// Verified accounts only. Contract: docs/api.md.
routerAdd(
	'GET',
	'/api/bananasplit/me',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { describeMe } = require(`${__hooks}/lib/me.js`);

		requireVerified(e);
		return e.json(200, describeMe(e.app, e.auth));
	},
	$apis.requireAuth('users')
);
