/// <reference path="../pocketbase/pb_data/types.d.ts" />

// GET /api/bananasplit/balances/me (bananasplit#38): what the caller owes or is owed in each of
// their groups, for the global balance card on the groups page. Verified accounts only (401
// anonymous, 403 unverified). Contract: docs/api.md.
routerAdd(
	'GET',
	'/api/bananasplit/balances/me',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { myBalances } = require(`${__hooks}/lib/balances-me.js`);

		requireVerified(e);
		return e.json(200, { groups: myBalances(e.app, e.auth.id) });
	},
	$apis.requireAuth('users')
);
