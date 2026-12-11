/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Deleting an account has rules of its own (ownership moves, participants become guests, a group
// left empty is deleted), so it only happens through DELETE /api/bananasplit/account
// (bananasplit#17). Both account routes take a password, so they get a per-IP limit.
const LABEL = '/api/bananasplit/account';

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
		const users = app.findCollectionByNameOrId('users');
		users.deleteRule = null;
		app.save(users);

		const settings = app.settings();
		const rules = plainRules(settings).filter((r) => r.label !== LABEL);
		rules.unshift({ label: LABEL, audience: '', duration: 60, maxRequests: 10 });
		settings.rateLimits.rules = rules;
		app.save(settings);
	},
	(app) => {
		const users = app.findCollectionByNameOrId('users');
		users.deleteRule = 'id = @request.auth.id';
		app.save(users);

		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== LABEL);
		app.save(settings);
	}
);
