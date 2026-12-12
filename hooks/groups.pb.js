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

// Edits a group and reconciles its participants in one transaction (bananasplit#26). Any member
// may edit, as in Spliit. Body: the group form's output, `{ name, information?, currency,
// currencyCode?, participants: [{ id?, name }] }`, where `participants` is the whole new list:
// an entry with an `id` is renamed, one without is created, an existing one that is missing is
// deleted. 409 when a participant to delete has expenses or is linked to an account, or when an id
// no longer exists. Logs UPDATE_GROUP. Responds { id }.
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
