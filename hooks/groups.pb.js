/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Model hook rather than a request hook so that groups created by custom routes get it too.
onRecordCreate((e) => {
	if (!String(e.record.get('currency') || '').trim()) {
		e.record.set('currency', '$');
	}
	e.next();
}, 'groups');

// The groups list in one request: for each group of the caller its participant count, the date of
// its latest expense and whether it is a favorite (bananasplit#20). Responds { groups: [...] }.
routerAdd(
	'GET',
	'/api/bananasplit/groups/summary',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const { groupSummaries } = require(`${__hooks}/lib/group-summary.js`);

		requireVerified(e);
		return e.json(200, { groups: groupSummaries(e.app, e.auth.id) });
	},
	$apis.requireAuth('users')
);

// Creates a group with its participants in one transaction and links the creator to one of them
// (bananasplit#18). Body: { name, information?, currency, currencyCode?, participants: [{ name }],
// me? } where `me` is the index of the creator's participant; without it a participant is created
// from the user's name. Responds { id }. Field errors use the i18n keys of #lib/schemas.ts.
routerAdd(
	'POST',
	'/api/bananasplit/groups',
	(e) => {
		const { GROUP_PARTICIPANTS, PARTICIPANT_NAME, textLength, validateCreateGroup } = require(
			`${__hooks}/lib/validation.js`
		);

		const { fieldErrors, jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);

		requireVerified(e);
		const { value, errors } = validateCreateGroup(jsonBody(e));
		if (errors) throw fieldErrors(errors);

		const participants = value.participants.map((p) => ({ name: p.name, user: '' }));
		if (value.me === null) {
			// The user's name may be too short for a participant or clash with a listed one; then the
			// client has to say which participant is them.
			const own = String(e.auth.getString('name') || '').trim();
			const clash = participants.some((p) => p.name.toLowerCase() === own.toLowerCase());
			const length = textLength(own);
			if (
				length < PARTICIPANT_NAME.min ||
				length > PARTICIPANT_NAME.max ||
				clash ||
				participants.length >= GROUP_PARTICIPANTS.max
			) {
				throw fieldErrors({ me: 'meRequired' });
			}
			participants.unshift({ name: own, user: e.auth.id });
		} else {
			participants[value.me].user = e.auth.id;
		}

		let groupId = '';
		e.app.runInTransaction((txApp) => {
			const group = new Record(txApp.findCollectionByNameOrId('groups'));
			group.set('name', value.name);
			group.set('information', value.information);
			group.set('currency', value.currency);
			group.set('currency_code', value.currencyCode);
			group.set('owner', e.auth.id);
			group.set('members', [e.auth.id]);
			txApp.save(group);

			const collection = txApp.findCollectionByNameOrId('participants');
			for (const p of participants) {
				const record = new Record(collection);
				record.set('group', group.id);
				record.set('name', p.name);
				record.set('user', p.user);
				txApp.save(record);
			}
			groupId = group.id;
		});

		return e.json(200, { id: groupId });
	},
	$apis.requireAuth('users')
);

// Edits a group's own fields (bananasplit#26). Any member may edit, as in Spliit. Body:
// `{ name, information?, currency, currencyCode? }`. Participants have their own routes below, so
// two people editing at once never overwrite each other's changes. Logs UPDATE_GROUP. Responds
// { id }.
routerAdd(
	'PUT',
	'/api/bananasplit/groups/{groupId}',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified, transaction } = require(
			`${__hooks}/lib/http.js`
		);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { applyGroupEdit } = require(`${__hooks}/lib/group-settings.js`);
		const { validateUpdateGroup } = require(`${__hooks}/lib/validation.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const { value, errors } = validateUpdateGroup(jsonBody(e));
		if (errors) throw fieldErrors(errors);

		transaction(e.app, (txApp) => {
			applyGroupEdit(txApp, txApp.findRecordById('groups', group.id), e.auth, value);
		});
		return e.json(200, { id: group.id });
	},
	$apis.requireAuth('users')
);

// Sets which categories the group hides from its expense form (bananasplit#117). Any member. Body
// `{ categories: [categoryId, ...] }`, the whole list: an empty one shows every category again.
// 400 `categories: invalidCategory` for an unknown id or the default category. Logs UPDATE_GROUP.
// Responds { id }.
routerAdd(
	'PUT',
	'/api/bananasplit/groups/{groupId}/hidden-categories',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified, transaction } = require(
			`${__hooks}/lib/http.js`
		);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { setHiddenCategories } = require(`${__hooks}/lib/group-settings.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const body = jsonBody(e);
		const ids = body && body.categories;
		if (!Array.isArray(ids) || ids.length > 200 || ids.some((id) => typeof id !== 'string')) {
			throw fieldErrors({ categories: 'invalidCategory' });
		}

		transaction(e.app, (txApp) => {
			setHiddenCategories(txApp, txApp.findRecordById('groups', group.id), e.auth, ids);
		});
		return e.json(200, { id: group.id });
	},
	$apis.requireAuth('users')
);

// Turns pairwise debts on or off for the group (bananasplit#170): the suggested payments follow
// each pair's own debts instead of the fewest payments. Any member. Body `{ pairwise: boolean }`;
// 400 `pairwise: invalid` otherwise. Logs UPDATE_GROUP (nothing when the setting does not
// change). Responds { id }.
routerAdd(
	'PUT',
	'/api/bananasplit/groups/{groupId}/pairwise-debts',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified, transaction } = require(
			`${__hooks}/lib/http.js`
		);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { setPairwiseDebts } = require(`${__hooks}/lib/group-settings.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const body = jsonBody(e);
		const pairwise = body && body.pairwise;
		if (typeof pairwise !== 'boolean') throw fieldErrors({ pairwise: 'invalid' });

		transaction(e.app, (txApp) => {
			setPairwiseDebts(txApp, txApp.findRecordById('groups', group.id), e.auth, pairwise);
		});
		return e.json(200, { id: group.id });
	},
	$apis.requireAuth('users')
);

// Adds a participant (bananasplit#105). Any member. Body `{ name }`. 400 `name:
// duplicateParticipantName` or `name: groupFull`. Logs UPDATE_GROUP. Responds 201 { id }.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/participants',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified, transaction } = require(
			`${__hooks}/lib/http.js`
		);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { addParticipant } = require(`${__hooks}/lib/group-settings.js`);
		const { GROUP_PARTICIPANTS, validateParticipantName } = require(`${__hooks}/lib/validation.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const { value, errors } = validateParticipantName(jsonBody(e));
		if (errors) throw fieldErrors(errors);

		const id = transaction(e.app, (txApp) =>
			addParticipant(
				txApp,
				txApp.findRecordById('groups', group.id),
				e.auth,
				value,
				GROUP_PARTICIPANTS.max
			)
		);
		return e.json(201, { id });
	},
	$apis.requireAuth('users')
);

// Renames a participant (bananasplit#105); who is linked to it does not change. Any member. Body
// `{ name }`. 400 `name: duplicateParticipantName`; 404 when the participant is not in the group.
// Logs UPDATE_GROUP. Responds 204.
routerAdd(
	'PATCH',
	'/api/bananasplit/groups/{groupId}/participants/{participantId}',
	(e) => {
		const { fieldErrors, jsonBody, requireVerified, transaction } = require(
			`${__hooks}/lib/http.js`
		);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { renameParticipant } = require(`${__hooks}/lib/group-settings.js`);
		const { validateParticipantName } = require(`${__hooks}/lib/validation.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		const { value, errors } = validateParticipantName(jsonBody(e));
		if (errors) throw fieldErrors(errors);

		transaction(e.app, (txApp) =>
			renameParticipant(
				txApp,
				txApp.findRecordById('groups', group.id),
				e.auth,
				e.request.pathValue('participantId'),
				value
			)
		);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Removes a participant (bananasplit#105). Any member. 409 `participants: participantInUse` when
// expenses refer to it, `participants: participantLinked` when a member is linked to it; 404 when
// it is not in the group. Logs UPDATE_GROUP. Responds 204.
routerAdd(
	'DELETE',
	'/api/bananasplit/groups/{groupId}/participants/{participantId}',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { removeParticipant } = require(`${__hooks}/lib/group-settings.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		transaction(e.app, (txApp) =>
			removeParticipant(
				txApp,
				txApp.findRecordById('groups', group.id),
				e.auth,
				e.request.pathValue('participantId')
			)
		);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Deactivates or reactivates a participant (bananasplit#151). Any member. Deactivating is 409
// `participants: participantLinked` for a participant a member is linked to; 404 when it is not in
// the group. Logs UPDATE_GROUP (nothing when the state does not change). Responds 204.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/participants/{participantId}/deactivate',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { setParticipantActive } = require(`${__hooks}/lib/group-settings.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		transaction(e.app, (txApp) =>
			setParticipantActive(
				txApp,
				txApp.findRecordById('groups', group.id),
				e.auth,
				e.request.pathValue('participantId'),
				false
			)
		);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/participants/{participantId}/activate',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { setParticipantActive } = require(`${__hooks}/lib/group-settings.js`);

		requireVerified(e);
		const group = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		transaction(e.app, (txApp) =>
			setParticipantActive(
				txApp,
				txApp.findRecordById('groups', group.id),
				e.auth,
				e.request.pathValue('participantId'),
				true
			)
		);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Gives the group a new invite key, which ends the old link (bananasplit#26). Owner only: another
// member gets 403, anyone else the usual 404. Responds { inviteKey }.
routerAdd(
	'POST',
	'/api/bananasplit/groups/{groupId}/invite/regenerate',
	(e) => {
		const { requireVerified, transaction } = require(`${__hooks}/lib/http.js`);
		const { writableGroup } = require(`${__hooks}/lib/expenses.js`);
		const { regenerateInviteKey } = require(`${__hooks}/lib/group-settings.js`);
		const { logMember } = require(`${__hooks}/lib/members.js`);

		requireVerified(e);
		const found = writableGroup(e.app, e.request.pathValue('groupId'), e.auth.id);
		if (found.getString('owner') !== e.auth.id) {
			throw new ForbiddenError('Only the owner can create a new invite link.');
		}
		const inviteKey = transaction(e.app, (txApp) => {
			const group = txApp.findRecordById('groups', found.id);
			const key = regenerateInviteKey(txApp, group);
			logMember(txApp, group, e.auth.id, 'INVITE_REGENERATED');
			return key;
		});
		return e.json(200, { inviteKey });
	},
	$apis.requireAuth('users')
);
