/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Sync protocol (bananasplit#55). Deletions are written as tombstones in the transaction of the
// delete itself, `rev` is bumped on every change to a synced row, and two routes feed the
// offline mirror: a per-group change feed and the list of groups. Contract: docs/api.md.

// Bump `rev` on every update, so a client can tell a changed row from one it already has. Expenses
// are not listed: the expense routes bump their own.
onRecordUpdate(
	(e) => {
		e.record.set('rev', e.record.getInt('rev') + 1);
		e.next();
	},
	'participants',
	'recurring_series'
);

onRecordUpdate((e) => {
	const { writeTombstone } = require(`${__hooks}/lib/sync.js`);

	const before = e.record.original().getStringSlice('members');
	e.record.set('rev', e.record.getInt('rev') + 1);
	e.next();

	const after = e.record.getStringSlice('members');
	for (const userId of before) {
		if (!after.includes(userId)) {
			writeTombstone(e.app, { collection: 'members', recordId: userId, groupId: e.record.id });
		}
	}
}, 'groups');

onRecordDelete(
	(e) => {
		const { writeTombstone } = require(`${__hooks}/lib/sync.js`);

		const tombstone = {
			collection: e.record.collection().name,
			recordId: e.record.id,
			groupId: e.record.getString('group'),
			rev: e.record.getInt('rev'),
			externalSource:
				e.record.collection().name === 'expenses' ? e.record.getString('external_source') : '',
			externalId: e.record.collection().name === 'expenses' ? e.record.getString('external_id') : ''
		};
		e.next();
		writeTombstone(e.app, tombstone);
	},
	'expenses',
	'participants',
	'recurring_series'
);

// A deleted group takes its members' copies with it: each of them hears it as "removed".
onRecordDelete((e) => {
	const { writeTombstone } = require(`${__hooks}/lib/sync.js`);

	const groupId = e.record.id;
	const members = e.record.getStringSlice('members');
	e.next();
	for (const userId of members) {
		writeTombstone(e.app, { collection: 'members', recordId: userId, groupId });
	}
}, 'groups');

routerAdd(
	'GET',
	'/api/bananasplit/groups/{groupId}/changes',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { memberGroup } = require(`${__hooks}/lib/expenses.js`);
		const { changes, parseFeedFilter, tombstoneExists } = require(`${__hooks}/lib/sync.js`);

		requireVerified(e);
		const groupId = e.request.pathValue('groupId');
		let group;
		try {
			group = memberGroup(e.app, groupId, e.auth.id);
		} catch (err) {
			// Someone who used to be in the group is told so; anyone else gets the plain 404.
			if (tombstoneExists(e.app, 'members', e.auth.id, groupId)) {
				throw new ForbiddenError('You are no longer a member of this group.');
			}
			throw err;
		}
		const query = e.request.url.query();
		const filter = parseFeedFilter(query.get('externalId'), query.get('source'));
		return e.json(
			200,
			changes(e.app, group, query.get('cursor'), query.get('limit'), Date.now(), filter)
		);
	},
	$apis.requireAuth('users')
);

routerAdd(
	'GET',
	'/api/bananasplit/sync/groups',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { groupSummaries } = require(`${__hooks}/lib/sync.js`);

		requireVerified(e);
		return e.json(200, groupSummaries(e.app, e.auth.id));
	},
	$apis.requireAuth('users')
);

// Daily: forget deletions that are past their retention (TOMBSTONE_RETENTION_DAYS, and
// EXTERNAL_ID_RETENTION_DAYS for expenses with an external id).
cronAdd('purgeTombstones', '23 3 * * *', () => {
	const { purgeTombstones } = require(`${__hooks}/lib/sync.js`);
	purgeTombstones($app, Date.now());
});
