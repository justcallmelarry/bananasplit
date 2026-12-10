/// <reference path="../../pocketbase/pb_data/types.d.ts" />

/**
 * Appends a row to a group's activity log. `userId` is empty for system actions (the recurring
 * cron); `expenseId` and `seriesId` are plain ids so the row outlives the record.
 */
function logActivity(app, { groupId, userId, type, participantId, expenseId, seriesId, data }) {
	const record = new Record(app.findCollectionByNameOrId('activities'));
	record.set('group', groupId);
	record.set('user', userId || '');
	record.set('activity_type', type);
	record.set('participant', participantId || '');
	record.set('expense', expenseId || '');
	record.set('series', seriesId || '');
	record.set('data', data || '');
	app.save(record);
	return record;
}

module.exports = { logActivity };
