/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Scheduled group deletion (bananasplit#29). Deleting a group only sets `delete_at`, a grace
// period away; the owner can restore it until then, and the daily purge job removes it for good
// afterwards. Contract: docs/api.md.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { getEnv, parseBool } = require(`${__hooks}/lib/env.js`);
const { linkedParticipant } = require(`${__hooks}/lib/invite.js`);

const DEFAULT_GRACE_DAYS = 30;
const MAX_GRACE_DAYS = 3650;
const DAY_MS = 24 * 60 * 60 * 1000;

function deletionEnabled() {
	return parseBool(getEnv('ENABLE_GROUP_DELETION'));
}

/** `GROUP_DELETION_GRACE_DAYS`: a whole number of days from 1 to 3650, otherwise 30. */
function graceDays() {
	const raw = getEnv('GROUP_DELETION_GRACE_DAYS');
	if (raw === undefined || !/^\d+$/.test(raw)) return DEFAULT_GRACE_DAYS;
	const days = Number(raw);
	return days >= 1 && days <= MAX_GRACE_DAYS ? days : DEFAULT_GRACE_DAYS;
}

/** A PocketBase date value for `ms` since the epoch. */
function dateValue(ms) {
	return new Date(ms).toISOString().replace('T', ' ');
}

function requireOwner(group, userId) {
	if (group.getString('owner') !== userId) {
		throw new ForbiddenError('Only the owner can do this.');
	}
}

function isScheduled(group) {
	return !group.getDateTime('delete_at').isZero();
}

/** The deletion date as milliseconds since the epoch. */
function deleteAtMs(group) {
	return Date.parse(group.getString('delete_at').replace(' ', 'T'));
}

function conflict(message, code) {
	return new ApiError(409, message, { group: new ValidationError(code, code) });
}

/**
 * Sets the group's deletion date a grace period from `now` and logs it. Scheduling a group that
 * is already scheduled changes nothing, so a repeated request is harmless. Returns the date.
 * Callers check who may do this and whether the feature is on.
 */
function scheduleGroupDeletion(app, group, user, now = Date.now()) {
	if (isScheduled(group)) return group.getString('delete_at');
	group.set('delete_at', dateValue(now + graceDays() * DAY_MS));
	app.save(group);
	const own = linkedParticipant(app, group, user.id);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'SCHEDULE_GROUP_DELETION',
		participantId: own ? own.id : '',
		data: group.getString('delete_at')
	});
	return group.getString('delete_at');
}

/** The owner schedules the deletion. 403 when the feature is off. */
function scheduleByOwner(app, group, user) {
	requireOwner(group, user.id);
	if (!deletionEnabled()) throw new ForbiddenError('Group deletion is turned off.');
	return scheduleGroupDeletion(app, group, user);
}

/**
 * The owner takes the group back. 409 `expired` once the date has passed, even if the purge job
 * has not run yet. A group that is not scheduled stays as it is. Restoring still works after the
 * feature is turned off, so nothing already scheduled is stuck.
 */
function restoreGroup(app, group, user, now = Date.now()) {
	requireOwner(group, user.id);
	if (!isScheduled(group)) return;
	if (deleteAtMs(group) <= now) {
		throw conflict(
			'This group is past its deletion date and can no longer be restored.',
			'expired'
		);
	}
	group.set('delete_at', '');
	app.save(group);
	const own = linkedParticipant(app, group, user.id);
	logActivity(app, {
		groupId: group.id,
		userId: user.id,
		type: 'RESTORE_GROUP',
		participantId: own ? own.id : ''
	});
}

/**
 * Deletes the groups whose date has passed, each in its own transaction, so one that fails stays
 * for the next run and does not hold up the rest. Everything in a group goes with it (the
 * relations cascade, and PocketBase removes the files of deleted records). Returns
 * `{ purged, failed }` with group ids.
 */
function purgeDeletedGroups(app, now = Date.now()) {
	const logger = app.logger();
	const due = app.findRecordsByFilter(
		'groups',
		'delete_at != "" && delete_at <= {:now}',
		'delete_at',
		0,
		0,
		{ now: dateValue(now) }
	);
	const purged = [];
	const failed = [];
	for (const found of due) {
		try {
			app.runInTransaction((txApp) => {
				const group = txApp.findRecordById('groups', found.id);
				if (!isScheduled(group) || deleteAtMs(group) > now) return;
				txApp.delete(group);
				const leftovers = txApp.findRecordsByFilter(
					'tombstones',
					'group = {:g} && collection != "members"',
					'',
					0,
					0,
					{ g: group.id }
				);
				for (const tombstone of leftovers) txApp.delete(tombstone);
			});
			purged.push(found.id);
		} catch (err) {
			failed.push(found.id);
			logger.error('group purge failed', 'group', found.id, 'error', String(err));
		}
	}
	if (due.length) {
		logger.info('deleted groups purged', 'due', due.length, 'purged', purged.length);
	}
	return { purged, failed };
}

module.exports = {
	DAY_MS,
	dateValue,
	deletionEnabled,
	graceDays,
	isScheduled,
	purgeDeletedGroups,
	restoreGroup,
	scheduleByOwner,
	scheduleGroupDeletion
};
