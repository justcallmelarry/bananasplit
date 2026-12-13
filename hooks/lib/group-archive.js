/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Archiving a group (bananasplit#113). The owner archives a group that is over, such as a trip,
// to keep it without deleting it. It stays open and editable, but the total balance leaves it
// out and its recurring expenses stop. Unarchiving brings both back. Contract: docs/api.md.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { dateValue } = require(`${__hooks}/lib/group-deletion.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);
const { skipMissedOccurrences } = require(`${__hooks}/lib/series.js`);

function requireOwner(group, userId) {
	if (group.getString('owner') !== userId) {
		throw new ForbiddenError('Only the owner can do this.');
	}
}

function isArchived(group) {
	return !group.getDateTime('archived_at').isZero();
}

function log(app, group, user, type) {
	const own = linkedParticipant(app, group, user.id);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type,
		participantId: own ? own.id : ''
	});
}

/**
 * Archives the group and logs it. An archived group keeps its first date, so a repeated request
 * changes nothing. Returns the date. Callers check the group is writable.
 */
function archiveGroup(app, group, user, now = Date.now()) {
	requireOwner(group, user.id);
	if (isArchived(group)) return group.getString('archived_at');
	group.set('archived_at', dateValue(now));
	app.save(group);
	log(app, group, user, 'ARCHIVE_GROUP');
	return group.getString('archived_at');
}

/**
 * Takes the group out of the archive and logs it. Recurring expenses that came due meanwhile are
 * skipped, not made: the first occurrence is the next one on or after today. A group that is not
 * archived stays as it is.
 */
function unarchiveGroup(app, group, user) {
	requireOwner(group, user.id);
	if (!isArchived(group)) return;
	group.set('archived_at', '');
	app.save(group);
	skipMissedOccurrences(app, group.id);
	log(app, group, user, 'UNARCHIVE_GROUP');
}

module.exports = { archiveGroup, isArchived, unarchiveGroup };
