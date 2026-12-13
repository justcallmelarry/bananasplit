/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The push test route (bananasplit#139) makes the helper call a push service, so it gets its own
// per-IP limit, before the generic `/api/` rule because the first matching path rule applies.
const LABEL = '/api/bananasplit/push/test';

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
		rules.unshift({ label: LABEL, audience: '', duration: 60, maxRequests: 6 });
		settings.rateLimits.rules = rules;
		app.save(settings);
	},
	(app) => {
		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== LABEL);
		app.save(settings);
	}
);
