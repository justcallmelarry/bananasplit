/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Editing a group and its invite link (bananasplit#26). Contract: docs/api.md.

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

/**
 * Applies a validated group edit inside a transaction: the group's own fields, then the
 * participants. `input.participants` is the complete new list; an entry with an `id` is an
 * existing participant (renamed when its name differs, its `user` link untouched), one without is
 * new, and an existing participant that is missing is deleted. Deleting is refused (409) for a
 * participant that expenses refer to or that a member is linked to, because removing the former
 * would delete those expenses with it and the latter would leave a member without a participant.
 */
function applyGroupEdit(app, group, user, input) {
	const existing = app.findRecordsByFilter('participants', 'group = {:g}', '', 0, 0, {
		g: group.id
	});
	const byId = new Map(existing.map((p) => [p.id, p]));

	const kept = new Set();
	input.participants.forEach((entry, i) => {
		if (!entry.id) return;
		if (!byId.has(entry.id)) {
			throw new ApiError(409, 'This participant no longer exists. Reload the group.', {
				[`participants.${i}.id`]: new ValidationError('participantGone', 'participantGone')
			});
		}
		if (kept.has(entry.id)) throw fieldErrors({ [`participants.${i}.id`]: 'invalid' });
		kept.add(entry.id);
	});

	for (const participant of existing) {
		if (kept.has(participant.id)) continue;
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
	}

	group.set('name', input.name);
	group.set('information', input.information);
	group.set('currency', input.currency);
	group.set('currency_code', input.currencyCode);
	app.save(group);

	for (const participant of existing) {
		if (!kept.has(participant.id)) app.delete(participant);
	}

	// A rename may take a name that another row holds until its own rename (a swap, or a chain
	// such as A to B and B to C). When that happens every renamed row passes through a placeholder,
	// so the unique name index never sees two rows with one name.
	const renames = input.participants.filter(
		(entry) => entry.id && byId.get(entry.id).getString('name') !== entry.name
	);
	const heldNow = new Map(
		existing.filter((p) => kept.has(p.id)).map((p) => [p.getString('name').toLowerCase(), p.id])
	);
	const collides = renames.some((entry) => {
		const holder = heldNow.get(entry.name.toLowerCase());
		return holder !== undefined && holder !== entry.id;
	});
	if (collides) {
		for (const entry of renames) {
			const participant = byId.get(entry.id);
			participant.set('name', `~${participant.id}`);
			app.save(participant);
		}
	}
	for (const entry of renames) {
		const participant = byId.get(entry.id);
		participant.set('name', entry.name);
		app.save(participant);
	}

	const collection = app.findCollectionByNameOrId('participants');
	for (const entry of input.participants) {
		if (entry.id) continue;
		const participant = new Record(collection);
		participant.set('group', group.id);
		participant.set('name', entry.name);
		app.save(participant);
	}

	const own = linkedParticipant(app, group, user.id);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'UPDATE_GROUP',
		participantId: own ? own.id : '',
		data: input.name
	});
}

/** A new invite key; the old link stops working at once. */
function regenerateInviteKey(app, group) {
	group.set('invite_key', $security.randomStringWithAlphabet(32, INVITE_ALPHABET));
	app.save(group);
	return group.getString('invite_key');
}

module.exports = { applyGroupEdit, regenerateInviteKey };
