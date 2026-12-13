/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Invite people to a group by email (bananasplit#114). Any member of a group that is not scheduled
// for deletion; the path puts the group id after a fixed prefix so the rate-limit rule of
// migration 1798000000 can match it (rules match path prefixes). Contract: docs/api.md.

// Body { email }. Answers 204 whether or not a mail went out. 403 when mail is not set up.
routerAdd(
	'POST',
	'/api/bananasplit/invite-email/{groupId}',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { inviteEmailEnabled, requestedAddress, sendInviteEmail } = require(
			`${__hooks}/lib/invite-email.js`
		);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		if (!inviteEmailEnabled(e.app)) throw new ForbiddenError('Invitations by email are off.');
		sendInviteEmail(e.app, group, e.auth, requestedAddress(e));
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

cronAdd('purgeInviteMails', '37 3 * * *', () => {
	const { purgeInviteMails } = require(`${__hooks}/lib/invite-email.js`);
	purgeInviteMails($app);
});
