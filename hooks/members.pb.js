/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Member management (bananasplit#27). Verified members only; anyone who is not a member of the
// group gets the usual 404. A member who leaves or is removed keeps their participant in the
// group as a guest, so expenses and balances do not change. Every route answers 204. Contract:
// docs/api.md.

// The caller leaves. 409 for the owner: `ownerMustTransfer`, or `soleOwner` when nobody else is in.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/leave',
	(e) => {
		const members = require(`${__hooks}/lib/members.js`);
		return members.inGroup(e, (txApp, group) => members.leaveGroup(txApp, group, e.auth.id));
	},
	$apis.requireAuth('users')
);

// Owner only: removes another member. 409 `ownerCannotBeRemoved` for the owner themselves.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/members/{userId}/remove',
	(e) => {
		const members = require(`${__hooks}/lib/members.js`);
		return members.inGroup(e, (txApp, group) =>
			members.removeOtherMember(txApp, group, e.auth.id, e.request.pathValue('userId'))
		);
	},
	$apis.requireAuth('users')
);

// Owner only. Body { userId }: another member, who becomes the owner.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/transfer-ownership',
	(e) => {
		const members = require(`${__hooks}/lib/members.js`);
		return members.inGroup(e, (txApp, group, body) =>
			members.transferOwnership(txApp, group, e.auth.id, body())
		);
	},
	$apis.requireAuth('users')
);

// Links a guest to a member without a participant. Body { userId? }: the caller by default; the
// owner may name another member.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/participants/{participantId}/link',
	(e) => {
		const members = require(`${__hooks}/lib/members.js`);
		return members.inGroup(e, (txApp, group, body) =>
			members.linkParticipant(txApp, group, e.auth.id, e.request.pathValue('participantId'), body())
		);
	},
	$apis.requireAuth('users')
);

// Frees a linked participant: the owner for anyone, a member for their own.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/participants/{participantId}/unlink',
	(e) => {
		const members = require(`${__hooks}/lib/members.js`);
		return members.inGroup(e, (txApp, group) =>
			members.unlinkParticipant(txApp, group, e.auth.id, e.request.pathValue('participantId'))
		);
	},
	$apis.requireAuth('users')
);
