/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Import of a Spliit JSON export (bananasplit#45). Contract: docs/api.md, docs/import.md. The
// export is read and mapped by hooks/lib/spliit.js (src/lib/import/spliit.ts); this module is the
// database side: the group and its participants, every expense through the keyed create (so a
// re-run adds nothing twice), and one activity entry for the whole run.

const { logActivity } = require(`${__hooks}/lib/activity.js`);
const { today } = require(`${__hooks}/lib/dates.js`);
const expenses = require(`${__hooks}/lib/expenses.js`);
const external = require(`${__hooks}/lib/external.js`);
const { fieldErrors, jsonBody, requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
const spliit = require(`${__hooks}/lib/spliit.js`);
const {
	GROUP_PARTICIPANTS,
	PARTICIPANT_NAME,
	textLength,
	validateCreateGroup,
	validateExpenseInput
} = require(`${__hooks}/lib/validation.js`);

const MAX_REPORTED_ROWS = 100;

/** Thrown inside the transaction to roll it back and answer with the rows that were refused. */
class ImportProblems {
	constructor(rows) {
		this.rows = rows;
	}
}

function parseRequest(body) {
	const errors = {};
	if (body.me !== undefined && body.me !== null && typeof body.me !== 'string')
		errors.me = 'invalid';
	if (body.groupId !== undefined && body.groupId !== null && typeof body.groupId !== 'string') {
		errors.groupId = 'invalid';
	}
	if (body.skipInvalid !== undefined && typeof body.skipInvalid !== 'boolean') {
		errors.skipInvalid = 'invalid';
	}
	if (Object.keys(errors).length) throw fieldErrors(errors);
	return {
		raw: body.data,
		me: body.me || '',
		groupId: body.groupId || '',
		skipInvalid: body.skipInvalid === true
	};
}

function readExport(raw) {
	const parsed = spliit.parseSpliitExport(raw);
	if (!parsed.ok) {
		if (parsed.error === 'tooManyExpenses') {
			throw new ApiError(413, 'The export has too many expenses.', {
				data: new ValidationError('tooManyExpenses', 'tooManyExpenses')
			});
		}
		throw fieldErrors({ data: parsed.error });
	}
	return parsed;
}

function categoryDirectory(app) {
	const categories = new Map();
	for (const category of app.findAllRecords('categories')) {
		categories.set(
			spliit.categoryLookupKey(category.getString('grouping'), category.getString('name')),
			category.id
		);
	}
	return categories;
}

/** A new group with the export's participants; the caller is the one chosen as `me`. */
function createGroup(txApp, user, data, me) {
	const index = data.participants.findIndex((p) => p.id === me);
	if (index === -1) throw fieldErrors({ me: 'meRequired' });
	const { value, errors } = validateCreateGroup({
		name: data.name,
		information: data.information,
		currency: data.currency,
		currencyCode: data.currencyCode,
		participants: data.participants.map((p) => ({ name: p.name })),
		me: index
	});
	if (errors) throw fieldErrors(errors);

	const group = new Record(txApp.findCollectionByNameOrId('groups'));
	group.set('name', value.name);
	group.set('information', value.information);
	group.set('currency', value.currency);
	group.set('currency_code', value.currencyCode);
	group.set('owner', user.id);
	group.set('members', [user.id]);
	txApp.save(group);

	const collection = txApp.findCollectionByNameOrId('participants');
	const ids = new Map();
	data.participants.forEach((p, i) => {
		const record = new Record(collection);
		record.set('group', group.id);
		record.set('name', value.participants[i].name);
		record.set('user', i === index ? user.id : '');
		txApp.save(record);
		ids.set(p.id, record.id);
	});
	return { group, participants: ids, created: data.participants.length };
}

/** An existing group the export is added to: participants are matched by name, the rest created. */
function openGroup(txApp, user, data, groupId) {
	const group = expenses.writableGroup(txApp, groupId, user.id);
	const code = group.getString('currency_code');
	const sameCurrency =
		code && data.currencyCode
			? code === data.currencyCode
			: group.getString('currency') === data.currency;
	if (!sameCurrency) throw fieldErrors({ currency: 'mismatch' });

	const existing = new Map();
	for (const record of txApp.findRecordsByFilter('participants', 'group = {:g}', '', 0, 0, {
		g: group.id
	})) {
		existing.set(record.getString('name').toLowerCase(), record.id);
	}

	const errors = {};
	const seen = new Set();
	data.participants.forEach((p, i) => {
		const name = p.name.trim();
		const length = textLength(name);
		if (length < PARTICIPANT_NAME.min) errors[`participants.${i}.name`] = 'min2';
		else if (length > PARTICIPANT_NAME.max) errors[`participants.${i}.name`] = 'max50';
		else if (seen.has(name.toLowerCase()))
			errors[`participants.${i}.name`] = 'duplicateParticipantName';
		seen.add(name.toLowerCase());
	});
	if (Object.keys(errors).length) throw fieldErrors(errors);

	const collection = txApp.findCollectionByNameOrId('participants');
	const ids = new Map();
	let created = 0;
	for (const p of data.participants) {
		const name = p.name.trim();
		let id = existing.get(name.toLowerCase());
		if (id === undefined) {
			if (existing.size >= GROUP_PARTICIPANTS.max) {
				throw fieldErrors({ participants: 'max100' });
			}
			const record = new Record(collection);
			record.set('group', group.id);
			record.set('name', name);
			record.set('user', '');
			txApp.save(record);
			id = record.id;
			existing.set(name.toLowerCase(), id);
			created++;
		}
		ids.set(p.id, id);
	}
	return { group, participants: ids, created };
}

/** Rows that cannot be stored, as the report shows them. */
function rowProblem(row, errors) {
	return { index: row.index, id: row.id, title: row.title, errors };
}

/**
 * Checks every row against the same rules as the expense routes, now that the participants exist.
 * Returns the rows to store with what each one needs, and the rows that were refused.
 */
function checkRows(data, rejected, directory) {
	const problems = rejected.slice();
	const rows = [];
	for (const row of data.expenses) {
		const { body, unknownParticipants } = spliit.expenseBody(row, directory);
		if (unknownParticipants) {
			problems.push(rowProblem(row, { paidFor: 'invalid' }));
			continue;
		}
		const { value, errors } = validateExpenseInput(body, today());
		if (errors) {
			problems.push(rowProblem(row, errors));
			continue;
		}
		rows.push({ row, value });
	}
	problems.sort((a, b) => a.index - b.index);
	return { rows, problems };
}

function importRun(txApp, user, request, parsed, categories) {
	const { data, rejected } = parsed;
	const target = request.groupId
		? openGroup(txApp, user, data, request.groupId)
		: createGroup(txApp, user, data, request.me);

	const { rows, problems } = checkRows(data, rejected, {
		participants: target.participants,
		categories
	});
	if (problems.length && !request.skipInvalid) throw new ImportProblems(problems);

	const report = { created: 0, exists: 0, deleted: 0, recomputed: 0, recurringIgnored: 0 };
	// Oldest first, so the expense numbers (bananasplit#192) follow the dates.
	rows.sort(
		(a, b) => a.row.expenseDate.localeCompare(b.row.expenseDate) || a.row.index - b.row.index
	);
	for (const { row, value } of rows) {
		if (row.recurrenceRule !== 'NONE') report.recurringIgnored++;
		const owed = spliit.spliitOwed(row, target.participants);
		if (owed === null) report.recomputed++;
		const outcome = external.keyedCreateTx(txApp, target.group, user, value, '', {
			onConflict: 'skip',
			recreateDeleted: false,
			owed: owed || undefined,
			log: false
		});
		if (outcome.status === 'created') report.created++;
		else if (outcome.status === 'deleted') report.deleted++;
		else report.exists++;
	}

	logActivity(txApp, {
		groupId: target.group.id,
		userId: user.id,
		type: 'EXPENSES_BATCH_CREATED',
		participantId: expenses.participantIdOf(txApp, target.group, user.id),
		data: JSON.stringify({
			source: spliit.SPLIIT_SOURCE,
			created: report.created,
			exists: report.exists,
			skipped: problems.length
		})
	});

	return {
		groupId: target.group.id,
		newGroup: !request.groupId,
		participantsCreated: target.created,
		...report,
		skipped: problems.slice(0, MAX_REPORTED_ROWS),
		skippedCount: problems.length
	};
}

/** `POST /api/bananasplit/groups/import`. */
function handleImport(e) {
	requireVerified(e);
	const request = parseRequest(jsonBody(e));
	const parsed = readExport(request.raw);
	const categories = categoryDirectory(e.app);

	try {
		const report = transaction(e.app, (txApp) =>
			importRun(txApp, e.auth, request, parsed, categories)
		);
		return e.json(200, report);
	} catch (err) {
		if (!(err instanceof ImportProblems)) throw err;
		return e.json(400, {
			status: 400,
			message: 'Some expenses cannot be imported.',
			data: { expenses: { code: 'invalidRows', message: 'invalidRows' } },
			rows: err.rows.slice(0, MAX_REPORTED_ROWS),
			rowCount: err.rows.length
		});
	}
}

module.exports = { handleImport };
