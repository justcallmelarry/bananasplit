/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The AI routes call a paid service (bananasplit#43), so they get their own per-IP limit.
const LABEL = '/api/bananasplit/ai/';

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
		rules.unshift({ label: LABEL, audience: '', duration: 600, maxRequests: 10 });
		settings.rateLimits.rules = rules;
		app.save(settings);
	},
	(app) => {
		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== LABEL);
		app.save(settings);
	}
);
