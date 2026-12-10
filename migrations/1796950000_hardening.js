/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Production settings that are not per-deployment (bananasplit#48): an upload rate limit, bounded
// logs and the batch API off (the app never uses it). Per-deployment values (proxy headers,
// backups, hiding the admin controls) come from the environment in hooks/settings.pb.js.
const UPLOAD_LABEL = 'expense_documents:create';
const DEFAULT_LOG_DAYS = 7;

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

		// Before `*:create`, which would otherwise match first: the first matching rule applies.
		const rules = plainRules(settings).filter((r) => r.label !== UPLOAD_LABEL);
		const generic = rules.findIndex((r) => r.label === '*:create');
		rules.splice(generic < 0 ? rules.length : generic, 0, {
			label: UPLOAD_LABEL,
			audience: '',
			duration: 600,
			maxRequests: 60
		});
		settings.rateLimits.rules = rules;

		// hooks/settings.pb.js applies LOGS_MAX_DAYS too, but on a fresh DB this migration runs after
		// that hook.
		const logDays = parseInt($os.getenv('LOGS_MAX_DAYS'), 10);
		settings.logs.maxDays = logDays > 0 ? logDays : DEFAULT_LOG_DAYS;

		settings.batch.enabled = false;
		app.save(settings);
	},
	(app) => {
		const settings = app.settings();
		settings.rateLimits.rules = plainRules(settings).filter((r) => r.label !== UPLOAD_LABEL);
		settings.logs.maxDays = 5;
		app.save(settings);
	}
);
