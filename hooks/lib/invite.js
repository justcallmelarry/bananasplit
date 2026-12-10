/// <reference path="../../pocketbase/pb_data/types.d.ts" />

const INVITE_KEY = /^[a-z0-9]{32}$/;

/**
 * The group behind an invite code. Malformed and unknown codes give the same 404 (a malformed one
 * never reaches the database); a group scheduled for deletion gives 410.
 */
function findInviteGroup(app, code) {
	if (!INVITE_KEY.test(String(code || ''))) throw new NotFoundError('Invite not found.');
	let group;
	try {
		group = app.findFirstRecordByFilter('groups', 'invite_key = {:code}', { code });
	} catch (_) {
		throw new NotFoundError('Invite not found.');
	}
	if (!group.getDateTime('delete_at').isZero()) {
		throw new ApiError(410, 'This group is scheduled for deletion.');
	}
	return group;
}

/** The participant in `group` linked to `userId`, or null. */
function linkedParticipant(app, group, userId) {
	try {
		return app.findFirstRecordByFilter('participants', 'group = {:g} && user = {:u}', {
			g: group.id,
			u: userId
		});
	} catch (_) {
		return null;
	}
}

module.exports = { findInviteGroup, linkedParticipant };
