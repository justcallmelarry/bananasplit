/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// What a script needs to call the expense routes without hard-coding ids (bananasplit#65): the
// signed-in user, their groups with currency and participants, and the categories. Contract:
// docs/api.md.

const { getCurrency } = require(`${__hooks}/lib/validation.js`);

/** The caller, their groups (with participants) and the categories, in a few queries. */
function describeMe(app, user) {
	const groups = app.findRecordsByFilter('groups', 'members.id ?= {:u}', 'name', 0, 0, {
		u: user.id
	});
	const participants = {};
	if (groups.length) {
		for (const p of app.findRecordsByFilter(
			'participants',
			'group.members.id ?= {:u}',
			'name',
			0,
			0,
			{ u: user.id }
		)) {
			const key = p.getString('group');
			(participants[key] ||= []).push({
				id: p.id,
				name: p.getString('name'),
				me: p.getString('user') === user.id
			});
		}
	}
	return {
		user: {
			id: user.id,
			name: user.getString('name'),
			email: user.email()
		},
		groups: groups.map((g) => ({
			id: g.id,
			name: g.getString('name'),
			currency: g.getString('currency'),
			currencyCode: g.getString('currency_code'),
			decimalDigits: getCurrency(g.getString('currency_code')).decimal_digits,
			owner: g.getString('owner') === user.id,
			deleteAt: g.getString('delete_at'),
			archivedAt: g.getString('archived_at'),
			participants: participants[g.id] || []
		})),
		categories: app.findAllRecords('categories').map((c) => ({
			id: c.id,
			key: c.getString('key'),
			grouping: c.getString('grouping'),
			name: c.getString('name')
		}))
	};
}

module.exports = { describeMe };
