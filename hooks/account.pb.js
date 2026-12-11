/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Account actions behind a password confirmation (bananasplit#17). Any signed-in user, verified or
// not: an unverified account must be able to get rid of itself. A wrong password is a 400 with
// `password: wrongPassword`. Contract: docs/api.md.

// Invalidates every session of the caller. Responds { token }: a fresh one for the calling device.
routerAdd(
	'POST',
	'/api/bananasplit/account/sign-out-everywhere',
	(e) => {
		const { requirePassword, signOutEverywhere } = require(`${__hooks}/lib/account.js`);

		requirePassword(e);
		return e.json(200, { token: signOutEverywhere(e.app, e.auth.id) });
	},
	$apis.requireAuth('users')
);

// Deletes the caller's account. Responds 204. See `deleteAccount` for what happens to their groups.
routerAdd(
	'DELETE',
	'/api/bananasplit/account',
	(e) => {
		const { deleteAccount, requirePassword } = require(`${__hooks}/lib/account.js`);

		requirePassword(e);
		deleteAccount(e.app, e.auth.id);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);
