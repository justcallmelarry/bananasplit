/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Cache of exchange rates the rates route fetched (bananasplit#40), so a rate for a past date is
// asked for once. Server only: no rule opens it to clients. A per-IP limit for the route sits
// before the generic `/api/` rule, because the first matching path rule applies.
const LABEL = '/api/bananasplit/rates';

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
		app.save(
			new Collection({
				type: 'base',
				name: 'rate_cache',
				listRule: null,
				viewRule: null,
				createRule: null,
				updateRule: null,
				deleteRule: null,
				fields: [
					{ type: 'text', name: 'key', required: true, max: 40 },
					{ type: 'text', name: 'body', max: 4000 },
					{ type: 'number', name: 'fetched_at', required: true, onlyInt: true }
				],
				indexes: ['CREATE UNIQUE INDEX `idx_rate_cache_key` ON `rate_cache` (`key`)']
			})
		);

		const settings = app.settings();
		const rules = plainRules(settings).filter((r) => r.label !== LABEL);
		rules.unshift({ label: LABEL, audience: '', duration: 60, maxRequests: 60 });
		settings.rateLimits.rules = rules;
		app.save(settings);
	},
	(app) => {
		app.delete(app.findCollectionByNameOrId('rate_cache'));
		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== LABEL);
		app.save(settings);
	}
);
