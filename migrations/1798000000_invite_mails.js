/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Invites sent by email (bananasplit#114): what the route in hooks/invite-email.pb.js needs to cap
// a user's mails a day and to send an address at most one mail a day per group. Server only, and
// the address is kept as a hash, for a day or two (the purge job deletes older rows). The route has
// its own per-IP limit, before the generic `/api/` rule because the first matching path rule
// applies.
const LABEL = '/api/bananasplit/invite-email/';

function plainRules(settings) {
	return settings.rateLimits.rules.map((r) => ({
		label: r.label,
		audience: r.audience,
		duration: r.duration,
		maxRequests: r.maxRequests
	}));
}

migrate(
	(app) => {
		const groups = app.findCollectionByNameOrId('groups');
		app.save(
			new Collection({
				type: 'base',
				name: 'invite_mails',
				listRule: null,
				viewRule: null,
				createRule: null,
				updateRule: null,
				deleteRule: null,
				fields: [
					{
						type: 'relation',
						name: 'group',
						required: true,
						collectionId: groups.id,
						cascadeDelete: true,
						maxSelect: 1
					},
					{
						type: 'relation',
						name: 'user',
						required: true,
						collectionId: '_pb_users_auth_',
						cascadeDelete: true,
						maxSelect: 1
					},
					{ type: 'text', name: 'email_hash', required: true, max: 64 },
					{ type: 'autodate', name: 'created', onCreate: true, onUpdate: false }
				],
				indexes: [
					'CREATE INDEX `idx_invite_mails_user` ON `invite_mails` (`user`, `created`)',
					'CREATE INDEX `idx_invite_mails_group` ON `invite_mails` (`group`, `email_hash`)'
				]
			})
		);

		const settings = app.settings();
		const rules = plainRules(settings).filter((r) => r.label !== LABEL);
		rules.unshift({ label: LABEL, audience: '', duration: 60, maxRequests: 10 });
		settings.rateLimits.rules = rules;
		app.save(settings);
	},
	(app) => {
		app.delete(app.findCollectionByNameOrId('invite_mails'));
		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== LABEL);
		app.save(settings);
	}
);
