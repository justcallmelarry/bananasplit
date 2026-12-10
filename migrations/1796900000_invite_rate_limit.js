/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Invite codes are 32 random characters, so guessing is hopeless, but the invite routes still get
// their own per-IP limit (bananasplit#19).
const LABEL = '/api/bananasplit/invite/';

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
		const settings = app.settings();
		const rules = plainRules(settings).filter((r) => r.label !== LABEL);
		// First, because the first matching path rule applies and `/api/` matches everything.
		rules.unshift({ label: LABEL, audience: '', duration: 60, maxRequests: 30 });
		settings.rateLimits.rules = rules;
		app.save(settings);
	},
	(app) => {
		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== LABEL);
		app.save(settings);
	}
);
