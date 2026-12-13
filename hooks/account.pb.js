/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Account actions behind a password confirmation (bananasplit#17, #103). Any signed-in user,
// verified or not: an unverified account must be able to get rid of itself. A wrong password is a
// 400 with `password: wrongPassword`. Contract: docs/api.md.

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

// Schedules the caller's account for deletion, signs it out everywhere and mails the restore link.
// Responds { deleteAt }. See `deleteAccount` for what happens to their groups once the date comes.
routerAdd(
	'DELETE',
	'/api/bananasplit/account',
	(e) => {
		const { mailRestoreLink, requirePassword, scheduleDeletion } = require(
			`${__hooks}/lib/account.js`
		);

		requirePassword(e);
		const { deleteAt, token } = scheduleDeletion(e.app, e.auth.id);
		mailRestoreLink(e.app, e.auth.id, deleteAt, token);
		return e.json(200, { deleteAt });
	},
	$apis.requireAuth('users')
);

// Public: a scheduled account cannot sign in, so it is restored with the mailed `token`, or with
// `email` and `password`. 409 `account: expired` after the date. Answers 204.
routerAdd('POST', '/api/bananasplit/account/restore', (e) => {
	const { restoreAccount, restoreSubject } = require(`${__hooks}/lib/account.js`);
	const { jsonBody } = require(`${__hooks}/lib/http.js`);

	restoreAccount(e.app, restoreSubject(e.app, jsonBody(e)).id);
	return e.noContent(204);
});

// A scheduled account gets no new session: 403 `account: scheduledForDeletion`, whose message is
// the deletion date.
onRecordAuthRequest((e) => {
	const { scheduledDeletion } = require(`${__hooks}/lib/account.js`);

	const deleteAt = scheduledDeletion(e.record);
	if (deleteAt) {
		throw new ApiError(403, 'This account is scheduled for deletion.', {
			account: new ValidationError('scheduledForDeletion', deleteAt)
		});
	}
	e.next();
}, 'users');

cronAdd('purgeDeletedAccounts', '27 3 * * *', () => {
	const { purgeDeletedAccounts } = require(`${__hooks}/lib/account.js`);
	purgeDeletedAccounts($app);
});
