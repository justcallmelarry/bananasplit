/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// What the groups list needs about every group of a user, in a constant number of queries
// however many groups there are (bananasplit#20). Contract: docs/api.md.

const MEMBER_OF = 'EXISTS (SELECT 1 FROM json_each(g.members) WHERE json_each.value = {:u})';

/**
 * The caller's groups as `[{ id, name, participantCount, lastExpenseDate, favorite }]`, newest
 * activity unsorted: ordering is the client's business. `lastExpenseDate` is the latest
 * `expense_date` (`YYYY-MM-DD`) or `''` for a group without expenses.
 */
function groupSummaries(app, userId) {
	const groups = app.findRecordsByFilter('groups', 'members.id ?= {:u}', '', 0, 0, { u: userId });
	if (groups.length === 0) return [];

	const participantCounts = arrayOf(new DynamicModel({ groupId: '', total: 0 }));
	app
		.db()
		.newQuery(
			`SELECT p."group" AS groupId, COUNT(*) AS total
			 FROM participants p JOIN groups g ON g.id = p."group"
			 WHERE ${MEMBER_OF}
			 GROUP BY p."group"`
		)
		.bind({ u: userId })
		.all(participantCounts);

	const lastDates = arrayOf(new DynamicModel({ groupId: '', lastDate: '' }));
	app
		.db()
		.newQuery(
			`SELECT e."group" AS groupId, MAX(e.expense_date) AS lastDate
			 FROM expenses e JOIN groups g ON g.id = e."group"
			 WHERE ${MEMBER_OF} AND COALESCE(e.deleted_at, '') = ''
			 GROUP BY e."group"`
		)
		.bind({ u: userId })
		.all(lastDates);

	const counts = {};
	for (const row of participantCounts) counts[row.groupId] = row.total;
	const last = {};
	for (const row of lastDates) last[row.groupId] = row.lastDate;

	const favorites = new Set(
		app
			.findRecordsByFilter('user_group_prefs', 'user = {:u} && favorite = true', '', 0, 0, {
				u: userId
			})
			.map((prefs) => prefs.getString('group'))
	);

	return groups.map((group) => ({
		id: group.id,
		name: group.getString('name'),
		participantCount: counts[group.id] || 0,
		lastExpenseDate: last[group.id] || '',
		favorite: favorites.has(group.id)
	}));
}

module.exports = { groupSummaries };
