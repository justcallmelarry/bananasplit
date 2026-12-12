/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Routes that call an OpenAI-compatible provider, a paid service, so they are opt-in and rate
// limited per IP (migrations/1797400000_ai_rate_limit.js). Contract: docs/api.md.

// POST /api/bananasplit/ai/receipt (bananasplit#43). Body: { documentId }. 403 when the feature is
// off, 503 without an API key, 404 for a document the caller cannot use, 422 when nothing could be
// read, 502 when the provider fails.
routerAdd(
	'POST',
	'/api/bananasplit/ai/receipt',
	(e) => {
		const { handleReceipt } = require(`${__hooks}/lib/receipt.js`);
		const { today } = require(`${__hooks}/lib/dates.js`);
		return handleReceipt(e, today());
	},
	$apis.requireAuth('users')
);
