/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Editing a group, its participants one request at a time (bananasplit#105), and its invite link
// (bananasplit#26). Contract: docs/api.md.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { fieldErrors } = require(`${__hooks}/lib/http.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);

const INVITE_ALPHABET = 'abcdefghij' + 'klmnopqrstuvwxyz0123456789';

function hasRecord(app, collection, filter, params) {
	try {
		app.findFirstRecordByFilter(collection, filter, params);
		return true;
	} catch (_) {
		return false;
	}
}

/** Whether an expense of the group names the participant as payer or among who it was paid for. */
function hasExpenses(app, groupId, participantId) {
	return (
		hasRecord(app, 'expenses', 'group = {:g} && paid_by = {:p}', {
			g: groupId,
			p: participantId
		}) ||
		hasRecord(app, 'expense_paid_for', 'expense.group = {:g} && participant = {:p}', {
			g: groupId,
			p: participantId
		})
	);
}

function logGroupUpdate(app, group, user) {
	const own = linkedParticipant(app, group, user.id);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'UPDATE_GROUP',
		participantId: own ? own.id : '',
		data: group.getString('name')
	});
}

/** Applies a validated edit of the group's own fields inside a transaction. */
function applyGroupEdit(app, group, user, input) {
	group.set('name', input.name);
	group.set('information', input.information);
	group.set('currency', input.currency);
	group.set('currency_code', input.currencyCode);
	app.save(group);
	logGroupUpdate(app, group, user);
}

/**
 * Replaces the group's hidden categories (bananasplit#117) with `ids`. 400 `categories:
 * invalidCategory` for an id that is not a category, or for the default one, which is always
 * offered. Duplicates are dropped.
 */
function setHiddenCategories(app, group, user, ids) {
	const { defaultCategoryId } = require(`${__hooks}/lib/categories.js`);

	const unique = [...new Set(ids)];
	const fallback = defaultCategoryId(app);
	for (const id of unique) {
		let exists = true;
		try {
			app.findRecordById('categories', id);
		} catch (_) {
			exists = false;
		}
		if (!exists || id === fallback) throw fieldErrors({ categories: 'invalidCategory' });
	}
	group.set('hidden_categories', unique);
	app.save(group);
	logGroupUpdate(app, group, user);
}

/** Sets the group's pairwise debts (bananasplit#170). Setting the value it has logs nothing. */
function setPairwiseDebts(app, group, user, pairwise) {
	if (group.getBool('pairwise_debts') === pairwise) return;
	group.set('pairwise_debts', pairwise);
	app.save(group);
	logGroupUpdate(app, group, user);
}

function participantsOf(app, group) {
	return app.findRecordsByFilter('participants', 'group = {:g}', '', 0, 0, { g: group.id });
}

function nameTaken(participants, name, exceptId) {
	const key = name.toLowerCase();
	return participants.some((p) => p.id !== exceptId && p.getString('name').toLowerCase() === key);
}

function participantOfGroup(app, group, participantId) {
	let participant;
	try {
		participant = app.findRecordById('participants', participantId);
	} catch (_) {
		throw new NotFoundError('Participant not found.');
	}
	if (participant.getString('group') !== group.id)
		throw new NotFoundError('Participant not found.');
	return participant;
}

/**
 * Adds a participant to the group. 400 `name: duplicateParticipantName` when someone in the group
 * has the name (any case), `name: groupFull` at the limit. Each participant change is its own
 * request, so two people editing the list at once never overwrite each other.
 */
function addParticipant(app, group, user, input, max) {
	const all = participantsOf(app, group);
	if (nameTaken(all, input.name, '')) {
		throw fieldErrors({ name: 'duplicateParticipantName' });
	}
	if (all.length >= max) throw fieldErrors({ name: 'groupFull' });
	const participant = new Record(app.findCollectionByNameOrId('participants'));
	participant.set('group', group.id);
	participant.set('name', input.name);
	app.save(participant);
	logGroupUpdate(app, group, user);
	return participant.id;
}

/** Renames a participant; its account link is untouched. 404 when it is not in the group. */
function renameParticipant(app, group, user, participantId, input) {
	const participant = participantOfGroup(app, group, participantId);
	if (participant.getString('name') === input.name) return;
	if (nameTaken(participantsOf(app, group), input.name, participant.id)) {
		throw fieldErrors({ name: 'duplicateParticipantName' });
	}
	participant.set('name', input.name);
	app.save(participant);
	logGroupUpdate(app, group, user);
}

/**
 * Removes a participant. 409 for one that expenses refer to (removing it would delete them) or
 * that a member is linked to (the member would be left without a participant); 404 when it is
 * not in the group.
 */
function removeParticipant(app, group, user, participantId) {
	const participant = participantOfGroup(app, group, participantId);
	const name = participant.getString('name');
	if (participant.getString('user')) {
		throw new ApiError(409, `${name} is linked to an account and cannot be removed.`, {
			participants: new ValidationError('participantLinked', name)
		});
	}
	if (hasExpenses(app, group.id, participant.id)) {
		throw new ApiError(409, `${name} has expenses and cannot be removed.`, {
			participants: new ValidationError('participantInUse', name)
		});
	}
	app.delete(participant);
	logGroupUpdate(app, group, user);
}

/**
 * Deactivates or reactivates a participant (bananasplit#151). An inactive participant keeps their
 * balance and history but is left out of new expenses and recurring occurrences. 409
 * `participants: participantLinked` for one a member is linked to; 404 when it is not in the
 * group. Setting the state it already has changes and logs nothing.
 */
function setParticipantActive(app, group, user, participantId, active) {
	const participant = participantOfGroup(app, group, participantId);
	if (participant.getBool('inactive') === !active) return;
	if (!active && participant.getString('user')) {
		const name = participant.getString('name');
		throw new ApiError(409, `${name} is linked to an account and cannot be deactivated.`, {
			participants: new ValidationError('participantLinked', name)
		});
	}
	participant.set('inactive', !active);
	app.save(participant);
	logGroupUpdate(app, group, user);
}

/** A new invite key; the old link stops working at once. */
function regenerateInviteKey(app, group) {
	group.set('invite_key', $security.randomStringWithAlphabet(32, INVITE_ALPHABET));
	app.save(group);
	return group.getString('invite_key');
}

module.exports = {
	setHiddenCategories,
	setPairwiseDebts,
	addParticipant,
	applyGroupEdit,
	regenerateInviteKey,
	removeParticipant,
	renameParticipant,
	setParticipantActive
};
