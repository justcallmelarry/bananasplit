/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Invite links (bananasplit#19): `${origin}/invite/<invite_key>`. Both routes need a verified user.
// Malformed and unknown codes are a 404, a group scheduled for deletion a 410.

// Preview: the group name, and for non-members the unlinked participants they could claim.
// Members get the group id; non-members learn nothing else about the group.
routerAdd(
	'GET',
	'/api/bananasplit/invite/{code}',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { findInviteGroup } = require(`${__hooks}/lib/invite.js`);
		const { GROUP_PARTICIPANTS } = require(`${__hooks}/lib/validation.js`);

		requireVerified(e);
		const group = findInviteGroup(e.app, e.request.pathValue('code'));
		const groupName = group.getString('name');

		if (group.getStringSlice('members').includes(e.auth.id)) {
			return e.json(200, { groupName, alreadyMember: true, groupId: group.id });
		}

		const participants = e.app.findRecordsByFilter('participants', 'group = {:g}', 'name', 0, 0, {
			g: group.id
		});
		return e.json(200, {
			groupName,
			alreadyMember: false,
			unclaimedParticipants: participants
				.filter((p) => !p.getString('user'))
				.map((p) => ({ id: p.id, name: p.getString('name') })),
			canAddParticipant: participants.length < GROUP_PARTICIPANTS.max
		});
	},
	$apis.requireAuth('users')
);

// Join: body { participantId } claims an unlinked participant, { newParticipantName } adds one,
// { noParticipant: true } joins without one (an account kept for the API, say). One transaction
// adds the user to `members` and links the participant. Joining again returns the existing
// participant. Responds { groupId, participantId, alreadyMember }; participantId is null without one.
routerAdd(
	'POST',
	'/api/bananasplit/invite/{code}/join',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);
		const { logActivity } = require(`${__hooks}/lib/activity.js`);
		const { findInviteGroup, linkedParticipant } = require(`${__hooks}/lib/invite.js`);
		const { GROUP_PARTICIPANTS, validateJoinGroup } = require(`${__hooks}/lib/validation.js`);

		requireVerified(e);
		const code = e.request.pathValue('code');
		const userId = e.auth.id;
		const body = jsonBody(e);

		// Errors are returned out of the transaction and thrown after it: an error thrown inside
		// reaches the client as a generic 400 instead of its own status. Each check runs before any
		// write, so returning early leaves nothing half done.
		let failure = null;
		let result = null;
		e.app.runInTransaction((txApp) => {
			let group;
			try {
				group = findInviteGroup(txApp, code);
			} catch (err) {
				failure = err;
				return;
			}
			const members = group.getStringSlice('members');
			const own = linkedParticipant(txApp, group, userId);

			const isMember = members.includes(userId);
			// A member without a participant can link one by sending a choice; without a choice they get
			// the plain answer, with participantId null.
			const choosing =
				body && (body.participantId !== undefined || body.newParticipantName !== undefined);
			if (isMember && (own || !choosing)) {
				result = { groupId: group.id, participantId: own ? own.id : null, alreadyMember: true };
				return;
			}

			// A former member whose participant stayed linked rejoins as that participant.
			let participant = own;
			if (!participant) {
				const { value, errors } = validateJoinGroup(body);
				if (errors) {
					failure = fieldErrors(errors);
					return;
				}
				if (value.participantId) {
					try {
						participant = txApp.findRecordById('participants', value.participantId);
					} catch (_) {
						participant = null;
					}
					if (!participant || participant.getString('group') !== group.id) {
						failure = new NotFoundError('Participant not found.');
						return;
					}
					if (participant.getString('user')) {
						failure = new ApiError(409, 'Someone else already joined as this participant.');
						return;
					}
				} else if (value.newParticipantName !== null) {
					const all = txApp.findRecordsByFilter('participants', 'group = {:g}', '', 0, 0, {
						g: group.id
					});
					const name = value.newParticipantName;
					if (all.some((p) => p.getString('name').toLowerCase() === name.toLowerCase())) {
						failure = fieldErrors({ newParticipantName: 'duplicateParticipantName' });
						return;
					}
					if (all.length >= GROUP_PARTICIPANTS.max) {
						failure = fieldErrors({ newParticipantName: 'groupFull' });
						return;
					}
					participant = new Record(txApp.findCollectionByNameOrId('participants'));
					participant.set('group', group.id);
					participant.set('name', name);
				}
				if (participant) {
					participant.set('user', userId);
					participant.set('inactive', false);
					txApp.save(participant);
				}
			}
			if (!isMember) {
				group.set('members', members.concat([userId]));
				txApp.save(group);
				logActivity(txApp, {
					groupId: group.id,
					userId,
					type: 'MEMBER_JOINED',
					participantId: participant ? participant.id : ''
				});
			}
			result = {
				groupId: group.id,
				participantId: participant ? participant.id : null,
				alreadyMember: isMember
			};
		});

		if (failure) throw failure;
		return e.json(200, result);
	},
	$apis.requireAuth('users')
);
