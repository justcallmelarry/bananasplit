/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Who is in a group and who they are in it (bananasplit#27). Contract: docs/api.md.

const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
const { fieldErrors, jsonBody, requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);
const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { findOrNull } = require(`${__hooks}/lib/sync.js`);

/**
 * The frame of every member route: verified caller, member of the group (404 otherwise), then
 * `action(txApp, group, body)` on a fresh copy of the group inside a transaction. Answers 204.
 */
function inGroup(e, action) {
	requireVerified(e);
	const found = memberGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
	transaction(e.app, (txApp) => {
		action(txApp, txApp.findRecordById('groups', found.id), () => jsonBody(e));
	});
	return e.noContent(204);
}

function conflict(message, path, code) {
	return new ApiError(409, message, { [path]: new ValidationError(code, code) });
}

function requireOwner(group, userId) {
	if (group.getString('owner') !== userId) {
		throw new ForbiddenError('Only the owner can do this.');
	}
}

/** What a member is called in the log: their participant's name, else their account's. */
function memberName(app, group, userId) {
	const own = linkedParticipant(app, group, userId);
	if (own) return own.getString('name');
	const user = findOrNull(app, 'users', userId);
	return user ? user.getString('name') : '';
}

function logMember(app, group, userId, type, data) {
	const own = linkedParticipant(app, group, userId);
	logActivity(app, {
		groupId: group.id,
		userId,
		type,
		participantId: own ? own.id : '',
		data: data || ''
	});
}

/** Takes `userId` out of `members`. Their participant stays, as a guest, so history is intact. */
function removeMember(app, group, userId) {
	group.set(
		'members',
		group.getStringSlice('members').filter((id) => id !== userId)
	);
	app.save(group);
	const own = linkedParticipant(app, group, userId);
	if (own) {
		own.set('user', '');
		app.save(own);
	}
}

/** The member leaves of their own accord: logged first, while their participant is still theirs. */
function memberLeaves(app, group, userId) {
	logMember(app, group, userId, 'MEMBER_LEFT');
	removeMember(app, group, userId);
}

/** A user leaves. The owner cannot: ownership moves first, or the group is deleted instead. */
function leaveGroup(app, group, userId) {
	const members = group.getStringSlice('members');
	if (!members.includes(userId)) throw new NotFoundError('Group not found.');
	if (group.getString('owner') === userId) {
		if (members.length > 1) {
			throw conflict('Make someone else the owner before you leave.', 'owner', 'ownerMustTransfer');
		}
		throw conflict('You are the only member. Delete the group instead.', 'owner', 'soleOwner');
	}
	memberLeaves(app, group, userId);
}

/** The owner removes another member. */
function removeOtherMember(app, group, callerId, userId) {
	requireOwner(group, callerId);
	if (userId === callerId) {
		throw conflict('The owner cannot be removed.', 'userId', 'ownerCannotBeRemoved');
	}
	if (!group.getStringSlice('members').includes(userId)) {
		throw new NotFoundError('Member not found.');
	}
	logMember(app, group, callerId, 'MEMBER_REMOVED', memberName(app, group, userId));
	removeMember(app, group, userId);
}

function transferOwnership(app, group, callerId, body) {
	requireOwner(group, callerId);
	const userId = body && body.userId;
	if (typeof userId !== 'string' || userId === '') throw fieldErrors({ userId: 'invalid' });
	if (userId === callerId) throw fieldErrors({ userId: 'alreadyOwner' });
	if (!group.getStringSlice('members').includes(userId)) {
		throw fieldErrors({ userId: 'notMember' });
	}
	logMember(app, group, callerId, 'OWNERSHIP_TRANSFERRED', memberName(app, group, userId));
	group.set('owner', userId);
	app.save(group);
}

function groupParticipant(app, group, participantId) {
	const participant = findOrNull(app, 'participants', participantId);
	if (!participant || participant.getString('group') !== group.id) {
		throw new NotFoundError('Participant not found.');
	}
	return participant;
}

/**
 * Links a guest to a member who has no participant yet. Members link themselves; the owner may
 * link anyone. Same end state as claiming a participant through the invite.
 */
function linkParticipant(app, group, callerId, participantId, body) {
	const requested = body && body.userId;
	if (requested !== undefined && requested !== null && typeof requested !== 'string') {
		throw fieldErrors({ userId: 'invalid' });
	}
	const userId = requested || callerId;
	if (userId !== callerId) requireOwner(group, callerId);

	const participant = groupParticipant(app, group, participantId);
	if (!group.getStringSlice('members').includes(userId)) {
		throw fieldErrors({ userId: 'notMember' });
	}
	if (participant.getString('user')) {
		throw conflict(
			'Someone is already linked to this participant.',
			'participant',
			'participantTaken'
		);
	}
	if (linkedParticipant(app, group, userId)) {
		throw conflict('This member already has a participant.', 'userId', 'userHasParticipant');
	}
	participant.set('user', userId);
	participant.set('inactive', false);
	app.save(participant);
	logMember(app, group, callerId, 'PARTICIPANT_LINKED', participant.getString('name'));
}

/** Frees a participant from its account; the member stays and picks (or is given) another. */
function unlinkParticipant(app, group, callerId, participantId) {
	const participant = groupParticipant(app, group, participantId);
	const linked = participant.getString('user');
	if (!linked) throw conflict('This participant is not linked.', 'participant', 'notLinked');
	if (linked !== callerId) requireOwner(group, callerId);
	participant.set('user', '');
	app.save(participant);
	const name = participant.getString('name');
	if (linked === callerId) {
		// Nobody is linked to the caller any more, so the row is attributed to the participant they were.
		logActivity(app, {
			groupId: group.id,
			userId: callerId,
			type: 'PARTICIPANT_UNLINKED',
			participantId: participant.id,
			data: name
		});
	} else {
		logMember(app, group, callerId, 'PARTICIPANT_UNLINKED', name);
	}
}

module.exports = {
	inGroup,
	removeMember,
	leaveGroup,
	logMember,
	memberName,
	memberLeaves,
	linkParticipant,
	removeOtherMember,
	transferOwnership,
	unlinkParticipant
};
