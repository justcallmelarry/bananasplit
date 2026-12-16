/// <reference path="../../pocketbase/pb_data/types.d.ts" />

const ACTOR_NAME_MAX = 255;

/**
 * Who did it, as a name the row keeps once the participant or the account is gone: the
 * participant's, else the user's, else nothing (a system action).
 */
function actorName(app, participantId, userId) {
	let name = '';
	if (participantId) {
		try {
			name = app.findRecordById('participants', participantId).getString('name');
		} catch (_) {
			name = '';
		}
	}
	if (!name && userId) {
		try {
			name = app.findRecordById('users', userId).getString('name');
		} catch (_) {
			name = '';
		}
	}
	return name.slice(0, ACTOR_NAME_MAX);
}

function numberOf(app, expenseId) {
	try {
		return app.findRecordById('expenses', expenseId).getInt('number');
	} catch (_) {
		return 0;
	}
}

/**
 * Appends a row to a group's activity log. `userId` is empty for system actions (the recurring
 * cron); `expenseId` and `seriesId` are plain ids so the row outlives the record. The actor's name
 * is copied onto the row, so it still reads after the participant is deleted. `involved` (the
 * participant ids an expense concerned) and `reimbursement` decide who is notified (bananasplit#159).
 * `changes` is what an expense edit changed (bananasplit#174, `expense-changes.js`). The
 * expense's number is copied too (bananasplit#176); pass `expenseNumber` when the expense is
 * already deleted.
 */
function logActivity(
	app,
	{
		groupId,
		userId,
		type,
		participantId,
		expenseId,
		expenseNumber,
		seriesId,
		data,
		involved,
		reimbursement,
		changes
	}
) {
	const record = new Record(app.findCollectionByNameOrId('activities'));
	record.set('group', groupId);
	record.set('user', userId || '');
	record.set('activity_type', type);
	record.set('participant', participantId || '');
	record.set('actor_name', actorName(app, participantId, userId));
	record.set('expense', expenseId || '');
	if (expenseId) record.set('expense_number', expenseNumber || numberOf(app, expenseId));
	record.set('series', seriesId || '');
	record.set('data', data || '');
	if (involved) record.set('involved', involved);
	if (changes) record.set('changes', changes);
	record.set('reimbursement', reimbursement === true);
	app.save(record);
	return record;
}

module.exports = { logActivity };
