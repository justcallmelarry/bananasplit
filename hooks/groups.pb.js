/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Model hook rather than a request hook so that groups created by custom routes get it too.
onRecordCreate((e) => {
	if (!String(e.record.get('currency') || '').trim()) {
		e.record.set('currency', '$');
	}
	e.next();
}, 'groups');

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

		if (!e.auth.verified()) throw new ForbiddenError('Verify your email address first.');

		const fieldErrors = (errors) => {
			const data = {};
			for (const path in errors) data[path] = new ValidationError(errors[path], errors[path]);
			return new BadRequestError('Check the highlighted fields.', data);
		};

		// Round-trip so the validator sees plain JS values rather than wrapped Go maps and slices.
		const body = JSON.parse(JSON.stringify(e.requestInfo().body || {}));
		const { value, errors } = validateCreateGroup(body);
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
