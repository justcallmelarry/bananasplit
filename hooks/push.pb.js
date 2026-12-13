/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Web push (bananasplit#116), off unless the helper in push/ is configured (PUSH_SERVICE_URL,
// PUSH_SERVICE_SECRET, VAPID_PUBLIC_KEY). The routes keep the caller's browser subscriptions; the
// hook below notifies the other members of a group when an activity is logged. Contract:
// docs/api.md, ARCHITECTURE.md "Web push".

// The endpoints of the caller's subscriptions, for telling whether this browser is among them.
routerAdd(
	'GET',
	'/api/bananasplit/push/subscriptions',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const push = require(`${__hooks}/lib/push.js`);
		requireVerified(e);
		return e.json(200, { endpoints: push.endpointsOf(e.app, e.auth.id) });
	},
	$apis.requireAuth('users')
);

// Body: a PushSubscription as JSON ({ endpoint, keys: { p256dh, auth } }), optional `label`.
// 403 when push is not set up on this server.
routerAdd(
	'POST',
	'/api/bananasplit/push/subscribe',
	(e) => {
		const { requireVerified } = require(`${__hooks}/lib/http.js`);
		const push = require(`${__hooks}/lib/push.js`);
		requireVerified(e);
		if (!push.pushConfig()) throw new ForbiddenError('Push notifications are not enabled.');
		push.subscribe(e.app, e.auth.id, push.requestedSubscription(e));
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Body { endpoint }. Removes the caller's subscription for it; unknown endpoints are not an error.
routerAdd(
	'POST',
	'/api/bananasplit/push/unsubscribe',
	(e) => {
		const { jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);
		const push = require(`${__hooks}/lib/push.js`);
		requireVerified(e);
		push.unsubscribe(e.app, e.auth.id, jsonBody(e).endpoint);
		return e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Body { endpoint, delayed }. A test notification to the caller's subscription for `endpoint`, now
// or 30 seconds later. 204 sent, 202 queued, 403 push off, 404 not the caller's endpoint, 502 the
// helper failed.
routerAdd(
	'POST',
	'/api/bananasplit/push/test',
	(e) => {
		const { jsonBody, requireVerified } = require(`${__hooks}/lib/http.js`);
		const push = require(`${__hooks}/lib/push.js`);
		requireVerified(e);
		const config = push.pushConfig();
		if (!config) throw new ForbiddenError('Push notifications are not enabled.');
		const body = jsonBody(e);
		const delayed = body.delayed === true;
		push.sendTest(e.app, config, e.auth, body.endpoint, delayed);
		return delayed ? e.json(202, {}) : e.noContent(204);
	},
	$apis.requireAuth('users')
);

// Every change that matters is logged as an activity, inside the route's transaction; this fires
// once it has committed.
onRecordAfterCreateSuccess((e) => {
	e.next();
	try {
		require(`${__hooks}/lib/push.js`).notifyActivity(e.app, e.record);
	} catch (err) {
		e.app.logger().warn('push: could not load the sender', 'error', String(err));
	}
}, 'activities');
