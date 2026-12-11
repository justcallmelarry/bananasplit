/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Sync protocol (bananasplit#55): tombstones for deleted rows, the change feed that clients pull
// into their offline mirror, and the purge that bounds how long deletions are remembered.
// Contract: docs/api.md.

const { getEnv } = require(`${__hooks}/lib/env.js`);
const { fieldErrors } = require(`${__hooks}/lib/http.js`);
const { EXTERNAL_ID_MAX, EXTERNAL_SOURCE_MAX, parseExternalText } = require(
	`${__hooks}/lib/validation.js`
);

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const PAID_FOR_EXPAND = 'expense_paid_for_via_expense';
const DOCUMENTS_EXPAND = 'expense_documents_via_expense';

/** Days a plain tombstone is kept; a client away longer must resync from scratch. */
function retentionDays() {
	const days = Number(getEnv('TOMBSTONE_RETENTION_DAYS'));
	return Number.isInteger(days) && days >= 1 ? days : 90;
}

/** Days a tombstone with an external key is kept (0 = forever), see bananasplit#64. */
function externalRetentionDays() {
	const raw = getEnv('EXTERNAL_ID_RETENTION_DAYS');
	const days = Number(raw);
	return raw !== undefined && Number.isInteger(days) && days >= 0 ? days : 365;
}

/** PocketBase's text form of a timestamp: `2026-12-10 16:00:00.123Z`, so strings sort by time. */
function msToDb(ms) {
	return new Date(ms).toISOString().replace('T', ' ');
}

function dbToMs(text) {
	return Date.parse(text.replace(' ', 'T'));
}

function findOrNull(app, collection, id) {
	try {
		return app.findRecordById(collection, id);
	} catch (_) {
		return null;
	}
}

/**
 * Remembers that a row was deleted. `collection` is `expenses`, `participants`,
 * `recurring_series`, or `members` (`recordId` is then the user who left the group).
 */
function writeTombstone(app, { collection, recordId, groupId, rev, externalSource, externalId }) {
	const record = new Record(app.findCollectionByNameOrId('tombstones'));
	record.set('collection', collection);
	record.set('record_id', recordId);
	record.set('group', groupId || '');
	record.set('deleted_at', msToDb(Date.now()));
	record.set('rev', rev || 0);
	record.set('external_source', externalSource || '');
	record.set('external_id', externalId || '');
	app.save(record);
}

function tombstoneExists(app, collection, recordId, groupId) {
	try {
		app.findFirstRecordByFilter(
			'tombstones',
			'collection = {:c} && record_id = {:r} && group = {:g}',
			{ c: collection, r: recordId, g: groupId }
		);
		return true;
	} catch (_) {
		return false;
	}
}

/**
 * Deletes tombstones past their retention. Plain ones go after `retentionDays()`; ones carrying an
 * external key stay for `externalRetentionDays()` (forever when 0).
 */
function purgeTombstones(app, nowMs) {
	const plainCutoff = msToDb(nowMs - retentionDays() * DAY_MS);
	app
		.db()
		.newQuery("DELETE FROM tombstones WHERE external_id = '' AND deleted_at < {:cutoff}")
		.bind({ cutoff: plainCutoff })
		.execute();

	const external = externalRetentionDays();
	if (external > 0) {
		app
			.db()
			.newQuery("DELETE FROM tombstones WHERE external_id != '' AND deleted_at < {:cutoff}")
			.bind({ cutoff: msToDb(nowMs - external * DAY_MS) })
			.execute();
	}
}

/**
 * A cursor is `<time ms>.<id>.<re-read 0|1>.<issued at ms>`: the last change a client has seen,
 * whether the next request re-reads that millisecond, and when it was issued. Clients treat it as
 * opaque.
 */
const CURSOR_PATTERN = /^(\d{1,16})\.([a-z0-9]{1,15})\.([01])\.(\d{1,16})$/;

function parseCursor(raw) {
	if (raw === undefined || raw === null || raw === '') return null;
	const match = CURSOR_PATTERN.exec(String(raw));
	if (!match) throw fieldErrors({ cursor: 'invalid' });
	return { ms: Number(match[1]), id: match[2], reread: match[3] === '1', at: Number(match[4]) };
}

function formatCursor({ ms, id, reread, at }) {
	return `${ms}.${id}.${reread ? 1 : 0}.${at}`;
}

function parseLimit(raw) {
	if (raw === undefined || raw === null || raw === '') return DEFAULT_LIMIT;
	const limit = Number(raw);
	if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
		throw fieldErrors({ limit: 'invalid' });
	}
	return limit;
}

// What the feed reads: each source's owner column, its time column, and any extra condition.
const SOURCES = [
	{ collection: 'groups', scope: 'id = {:g}', time: 'updated' },
	{ collection: 'participants', scope: 'group = {:g}', time: 'updated' },
	{ collection: 'expenses', scope: 'group = {:g}', time: 'updated' },
	{ collection: 'recurring_series', scope: 'group = {:g}', time: 'updated' },
	{ collection: 'tombstones', scope: "group = {:g} && collection != 'members'", time: 'deleted_at' }
];

/**
 * The optional `externalId` / `source` query of the feed (bananasplit#64): only expenses with that
 * key, and the deletions of such expenses. `source` alone matches every expense of that source.
 */
function parseFeedFilter(rawExternalId, rawSource) {
	const errors = {};
	const id = parseExternalText(rawExternalId, EXTERNAL_ID_MAX);
	const source = parseExternalText(rawSource, EXTERNAL_SOURCE_MAX);
	if (id.error) errors.externalId = id.error;
	if (source.error) errors.source = source.error;
	if (Object.keys(errors).length) throw fieldErrors(errors);
	if (id.text === '' && source.text === '') return null;
	return { externalId: id.text, source: source.text };
}

function keyScope(filter) {
	const parts = [];
	if (filter.externalId) parts.push('external_id = {:ei}');
	if (filter.source || filter.externalId) parts.push('external_source = {:es}');
	return parts.join(' && ');
}

function sourceFilter(source, cursor) {
	if (!cursor) return source.scope;
	const { time } = source;
	if (cursor.reread) return `${source.scope} && ${time} >= {:u}`;
	return `${source.scope} && (${time} > {:u} || (${time} = {:u} && id > {:id}))`;
}

const compareChanges = (a, b) =>
	a.time < b.time ? -1 : a.time > b.time ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * One page of everything that changed in a group after `cursor` (all of it for no cursor), in
 * `(time, id)` order across the group, participants, expenses, series and deletions.
 *
 * A page that ends the feed hands out a cursor that re-reads its last millisecond: rows saved by
 * a transaction that committed after this read can share that millisecond. Clients merge by id, so
 * a row delivered twice is harmless. A page that has more after it hands out a strict cursor, so
 * paging always moves on even when a whole page shares one millisecond.
 */
function changes(app, group, rawCursor, rawLimit, nowMs, filter = null) {
	const cursor = parseCursor(rawCursor);
	const limit = parseLimit(rawLimit);
	const empty = {
		cursor: '',
		hasMore: false,
		resyncRequired: true,
		group: null,
		participants: [],
		expenses: [],
		series: [],
		deleted: []
	};
	if (cursor && cursor.at < nowMs - retentionDays() * DAY_MS) return empty;

	const params = { g: group.id };
	if (cursor) {
		params.u = msToDb(cursor.ms);
		params.id = cursor.id;
	}
	if (filter) {
		params.ei = filter.externalId;
		params.es = filter.source;
	}
	const sources = filter
		? SOURCES.filter(
				(source) => source.collection === 'expenses' || source.collection === 'tombstones'
			).map((source) =>
				Object.assign({}, source, { scope: `${source.scope} && ${keyScope(filter)}` })
			)
		: SOURCES;
	let found = [];
	for (const source of sources) {
		const rows = app.findRecordsByFilter(
			source.collection,
			sourceFilter(source, cursor),
			`+${source.time},+id`,
			limit + 1,
			0,
			params
		);
		for (const record of rows) {
			found.push({
				collection: source.collection,
				record,
				id: record.id,
				time: record.getString(source.time)
			});
		}
	}
	found.sort(compareChanges);
	const hasMore = found.length > limit;
	const page = found.slice(0, limit);

	const last = page.length ? page[page.length - 1] : null;
	const next = last
		? { ms: dbToMs(last.time), id: last.id, reread: !hasMore, at: nowMs }
		: cursor
			? { ms: cursor.ms, id: cursor.id, reread: true, at: nowMs }
			: null;

	const pick = (name) => page.filter((c) => c.collection === name).map((c) => c.record);
	const expenses = pick('expenses');
	if (expenses.length) app.expandRecords(expenses, [PAID_FOR_EXPAND, DOCUMENTS_EXPAND], null);

	return {
		cursor: next ? formatCursor(next) : '',
		hasMore,
		resyncRequired: false,
		group: pick('groups')[0] || null,
		participants: pick('participants'),
		expenses,
		series: pick('recurring_series'),
		deleted: pick('tombstones').map((t) => ({
			collection: t.getString('collection'),
			id: t.getString('record_id'),
			rev: t.getInt('rev')
		}))
	};
}

/**
 * The caller's groups, and the groups they used to be in (removed, left, or deleted) so the
 * client can drop its copy.
 */
function groupSummaries(app, userId) {
	const groups = app.findRecordsByFilter('groups', 'members.id ?= {:u}', '-updated', 0, 0, {
		u: userId
	});
	const current = new Set(groups.map((g) => g.id));

	const removedAt = {};
	const tombstones = app.findRecordsByFilter(
		'tombstones',
		"collection = 'members' && record_id = {:u}",
		'+deleted_at',
		0,
		0,
		{ u: userId }
	);
	for (const t of tombstones) removedAt[t.getString('group')] = t.getString('deleted_at');

	return {
		groups: groups.map((g) => ({
			id: g.id,
			name: g.getString('name'),
			rev: g.getInt('rev'),
			updated: g.getString('updated')
		})),
		removedGroups: Object.keys(removedAt)
			.filter((id) => !current.has(id))
			.map((id) => ({ id, removedAt: removedAt[id] }))
	};
}

module.exports = {
	DOCUMENTS_EXPAND,
	changes,
	findOrNull,
	groupSummaries,
	parseFeedFilter,
	purgeTombstones,
	retentionDays,
	tombstoneExists,
	writeTombstone
};
