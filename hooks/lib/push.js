/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Web push (bananasplit#116). Sending needs ES256 signing and RFC 8291 encryption, which the JSVM
// cannot do, so the hooks hand finished messages to the helper in push/ and only deal with who
// gets what. Everything here is inert until PUSH_SERVICE_URL, PUSH_SERVICE_SECRET and
// VAPID_PUBLIC_KEY are all set. Contract: docs/api.md.

const { getEnv } = require(`${__hooks}/lib/env.js`);
const { fieldErrors, jsonBody } = require(`${__hooks}/lib/http.js`);
const catalogs = require(`${__hooks}/lib/push-messages.js`);
const { getCurrency } = require(`${__hooks}/lib/validation.js`);
const moneyFormats = require(`${__hooks}/lib/money-formats.js`);
const { formatMoneyPlain, resolveFormatLocale } = require(`${__hooks}/lib/money-plain.js`);

const FALLBACK_LOCALE = 'en-US';
const NOTIFYING = [
	'CREATE_EXPENSE',
	'UPDATE_EXPENSE',
	'DELETE_EXPENSE',
	'RESTORE_EXPENSE',
	'MEMBER_JOINED'
];
/** Seconds the request that caused a notification waits for the helper. */
const SEND_TIMEOUT = 3;
const BATCH_SIZE = 200;
const MAX_PER_USER = 10;
const MAX_ENDPOINT = 2048;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
/** Seconds a delayed test notification waits; the helper holds it, so the request does not. */
const TEST_DELAY = 30;

/** The helper's address and secret, or null when push is off. */
function pushConfig() {
	const url = getEnv('PUSH_SERVICE_URL');
	const secret = getEnv('PUSH_SERVICE_SECRET');
	const publicKey = getEnv('VAPID_PUBLIC_KEY');
	if (!url || !secret || !publicKey || !/^https?:\/\//.test(url)) return null;
	return { url: url.replace(/\/+$/, ''), secret, publicKey };
}

/** What the config route tells the SPA: the key to subscribe with, empty when push is off. */
function publicKey() {
	const config = pushConfig();
	return config ? config.publicKey : '';
}

function catalogFor(locale) {
	const wanted = String(locale || '').toLowerCase();
	const language = wanted.split('-')[0];
	const codes = Object.keys(catalogs);
	const code =
		codes.find((c) => c.toLowerCase() === wanted) ||
		codes.find((c) => c.toLowerCase().split('-')[0] === language) ||
		FALLBACK_LOCALE;
	return catalogs[code];
}

function render(locale, key, values) {
	const template = catalogFor(locale)[key] || catalogs[FALLBACK_LOCALE][key] || '';
	return template.replace(/\{(\w+)\}/g, (_, name) =>
		String(values[name] === undefined ? '' : values[name])
	);
}

/**
 * Integer minor units as the recipient's regional format and currency display write them in the
 * app. Auto (no format_locale) is the browser's choice, which the server cannot see, so the
 * interface language stands in.
 */
function formatAmount(group, minor, recipient) {
	const currency = getCurrency(group.getString('currency_code'));
	if (!currency.code) currency.symbol = group.getString('currency');
	const locale = resolveFormatLocale(
		moneyFormats,
		recipient.getString('format_locale'),
		recipient.getString('locale')
	);
	return formatMoneyPlain(
		moneyFormats,
		minor,
		currency,
		locale,
		recipient.getString('currency_display') === 'code' ? 'code' : 'symbol'
	);
}

function owedBy(app, expenseId, participantId) {
	if (!participantId) return 0;
	const rows = app.findAllRecords(
		'expense_paid_for',
		$dbx.hashExp({ expense: expenseId, participant: participantId })
	);
	return rows.length ? rows[0].getInt('amount') : 0;
}

const KEYS = {
	CREATE_EXPENSE: 'Push.created',
	UPDATE_EXPENSE: 'Push.updated',
	RESTORE_EXPENSE: 'Push.restored'
};

/** The notification for one recipient, or null when there is nothing to say. */
function notificationFor(app, activity, group, expense, recipient, participantId) {
	const type = activity.getString('activity_type');
	const locale = recipient.getString('locale');
	const actor = activity.getString('actor_name') || render(locale, 'Push.someone', {});
	const groupUrl = `/groups/${group.id}/expenses`;
	let body = '';
	let url = groupUrl;

	if (type === 'MEMBER_JOINED') {
		body = render(locale, 'Push.joined', { actor });
	} else if (type === 'DELETE_EXPENSE') {
		body = render(locale, 'Push.deleted', { actor, title: activity.getString('data') });
		// Deleting is soft (bananasplit#177): the page shows the expense until it is purged.
		url = `${groupUrl}/${activity.getString('expense')}`;
	} else if (expense) {
		const share = owedBy(app, expense.id, participantId);
		const key = (KEYS[type] || 'Push.updated') + (share > 0 ? 'Owe' : '');
		body = render(locale, key, {
			actor,
			title: expense.getString('title'),
			amount: formatAmount(group, expense.getInt('amount'), recipient),
			share: formatAmount(group, share, recipient)
		});
		url = `${groupUrl}/${expense.id}`;
	} else {
		return null;
	}

	return {
		title: group.getString('name'),
		body,
		url,
		tag: activity.id,
		lang: locale || FALLBACK_LOCALE
	};
}

/** The fields that turn a category off; other people's reimbursements are off unless turned on. */
const OFF_FIELDS = {
	expensesMine: 'push_expenses_mine_off',
	expensesOthers: 'push_expenses_others_off',
	reimbursementsMine: 'push_reimbursements_mine_off',
	members: 'push_members_off'
};

/** The participant ids an expense activity concerned, as logged with it. */
function involvedIn(activity) {
	try {
		const ids = JSON.parse(toString(activity.get('involved')) || '[]');
		return Array.isArray(ids) ? ids : [];
	} catch (_) {
		return [];
	}
}

/** Which of the member's categories (bananasplit#159) the activity falls in. */
function categoryOf(activity, participantId) {
	if (activity.getString('activity_type') === 'MEMBER_JOINED') return 'members';
	const mine = participantId !== '' && involvedIn(activity).includes(participantId);
	const kind = activity.getBool('reimbursement') ? 'reimbursements' : 'expenses';
	return kind + (mine ? 'Mine' : 'Others');
}

/**
 * Whether the member is told about the category: by the group's own set when they gave it one
 * (`push_custom`), otherwise by their account's defaults. Both hold the change from the built-in
 * default, so an untouched record lets everything but other people's reimbursements through.
 */
function wants(user, prefs, category) {
	const source = prefs !== undefined && prefs.getBool('push_custom') ? prefs : user;
	if (category === 'reimbursementsOthers') return source.getBool('push_reimbursements_others_on');
	return !source.getBool(OFF_FIELDS[category]);
}

function recipientsOf(app, group, actorId) {
	return group.getStringSlice('members').filter((id) => id !== actorId);
}

/** Posts the batch to the helper; deletes the subscriptions it reports gone. Throws on transport trouble. */
function deliver(app, config, entries, delay) {
	for (let start = 0; start < entries.length; start += BATCH_SIZE) {
		const batch = entries.slice(start, start + BATCH_SIZE);
		const response = $http.send({
			url: `${config.url}/send`,
			method: 'POST',
			headers: { 'content-type': 'application/json', 'x-push-secret': config.secret },
			body: JSON.stringify({
				messages: batch.map((entry) => ({
					subscription: {
						endpoint: entry.record.getString('endpoint'),
						keys: { p256dh: entry.record.getString('p256dh'), auth: entry.record.getString('auth') }
					},
					payload: entry.payload
				})),
				...(delay ? { delay } : {})
			}),
			timeout: SEND_TIMEOUT
		});
		if (delay && response.statusCode === 202) continue;
		const results = response.json && response.json.results;
		if (response.statusCode !== 200 || !Array.isArray(results)) {
			throw new Error(`the push helper answered ${response.statusCode}`);
		}
		results.forEach((result, index) => {
			if (result.status !== 'gone') return;
			try {
				app.delete(batch[index].record);
			} catch (_) {
				// Already removed by a concurrent send.
			}
		});
	}
}

/**
 * Tells the other members of the activity's group about it. Never throws: the change is already
 * committed, and a helper that is down or slow only costs the notification.
 */
function notifyActivity(app, activity) {
	const config = pushConfig();
	if (!config) return;
	try {
		if (!NOTIFYING.includes(activity.getString('activity_type'))) return;
		const actorId = activity.getString('user');
		if (!actorId) return;

		const group = app.findRecordById('groups', activity.getString('group'));
		const recipients = recipientsOf(app, group, actorId);
		if (!recipients.length) return;
		const subscriptions = app.findAllRecords('push_subscriptions', $dbx.in('user', ...recipients));
		if (!subscriptions.length) return;

		const expenseId = activity.getString('expense');
		let expense = null;
		if (expenseId && activity.getString('activity_type') !== 'DELETE_EXPENSE') {
			expense = app.findRecordById('expenses', expenseId);
		}
		const participants = app.findAllRecords('participants', $dbx.hashExp({ group: group.id }));
		const users = {};
		app.findRecordsByIds('users', recipients).forEach((user) => (users[user.id] = user));
		const prefs = {};
		app
			.findAllRecords('user_group_prefs', $dbx.hashExp({ group: group.id }))
			.forEach((row) => (prefs[row.getString('user')] = row));

		const entries = [];
		for (const record of subscriptions) {
			const userId = record.getString('user');
			const participant = participants.find((p) => p.getString('user') === userId);
			const category = categoryOf(activity, participant ? participant.id : '');
			if (!users[userId] || !wants(users[userId], prefs[userId], category)) continue;
			const payload = notificationFor(
				app,
				activity,
				group,
				expense,
				users[userId],
				participant ? participant.id : ''
			);
			if (payload) entries.push({ record, payload });
		}
		if (entries.length) deliver(app, config, entries);
	} catch (err) {
		app.logger().warn('push: could not send notifications', 'error', String(err));
	}
}

/**
 * A test notification to one of the caller's own subscriptions, now or after TEST_DELAY seconds
 * (sent by the helper, so it arrives with the app closed). Throws 404 for an endpoint the caller
 * has not registered and 502 when the helper did not take it.
 */
function sendTest(app, config, user, endpoint, delayed) {
	const record = app.findAllRecords(
		'push_subscriptions',
		$dbx.hashExp({ user: user.id, endpoint: typeof endpoint === 'string' ? endpoint : '' })
	)[0];
	if (!record) throw new NotFoundError('This browser is not registered for notifications.');
	const locale = user.getString('locale');
	const payload = {
		title: render(locale, 'Push.testTitle', {}),
		body: delayed
			? render(locale, 'Push.testDelayed', { seconds: TEST_DELAY })
			: render(locale, 'Push.test', {}),
		url: '/account',
		tag: `test-${Date.now()}`,
		lang: locale || FALLBACK_LOCALE
	};
	try {
		deliver(app, config, [{ record, payload }], delayed ? TEST_DELAY : 0);
	} catch (err) {
		app.logger().warn('push: could not send a test notification', 'error', String(err));
		throw new ApiError(502, 'The notification could not be sent.');
	}
}

function validEndpoint(endpoint) {
	if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT) return false;
	const match = /^https:\/\/([^/?#:@]+)(?::\d+)?\//.exec(endpoint);
	return !!match && match[1].includes('.') && !/^[\d.]+$/.test(match[1]) && !/^\[/.test(match[1]);
}

/** The subscription from the body, in the shape of `PushSubscription.toJSON()`. */
function requestedSubscription(e) {
	const body = jsonBody(e);
	const keys = body.keys && typeof body.keys === 'object' ? body.keys : {};
	const errors = {};
	if (!validEndpoint(body.endpoint)) errors.endpoint = 'endpointInvalid';
	if (typeof keys.p256dh !== 'string' || !BASE64URL.test(keys.p256dh) || keys.p256dh.length > 200) {
		errors['keys.p256dh'] = 'keyInvalid';
	}
	if (typeof keys.auth !== 'string' || !BASE64URL.test(keys.auth) || keys.auth.length > 100) {
		errors['keys.auth'] = 'keyInvalid';
	}
	if (Object.keys(errors).length) throw fieldErrors(errors);
	return {
		endpoint: body.endpoint,
		p256dh: keys.p256dh,
		auth: keys.auth,
		label: typeof body.label === 'string' ? body.label.slice(0, 200) : ''
	};
}

/**
 * Stores the caller's subscription. An endpoint is one browser profile, so one already stored for
 * someone else (a shared device, another account signed in since) moves to the caller. The oldest
 * subscriptions beyond ten per user go.
 */
function subscribe(app, userId, input) {
	let record;
	try {
		record = app.findFirstRecordByData('push_subscriptions', 'endpoint', input.endpoint);
	} catch (_) {
		record = new Record(app.findCollectionByNameOrId('push_subscriptions'));
		record.set('endpoint', input.endpoint);
	}
	record.set('user', userId);
	record.set('p256dh', input.p256dh);
	record.set('auth', input.auth);
	record.set('label', input.label);
	app.save(record);

	const own = app.findRecordsByFilter('push_subscriptions', 'user = {:u}', '-updated', 0, 0, {
		u: userId
	});
	own.slice(MAX_PER_USER).forEach((old) => app.delete(old));
}

function unsubscribe(app, userId, endpoint) {
	app
		.findAllRecords(
			'push_subscriptions',
			$dbx.hashExp({ user: userId, endpoint: typeof endpoint === 'string' ? endpoint : '' })
		)
		.forEach((record) => app.delete(record));
}

function endpointsOf(app, userId) {
	return app
		.findAllRecords('push_subscriptions', $dbx.hashExp({ user: userId }))
		.map((record) => record.getString('endpoint'));
}

module.exports = {
	endpointsOf,
	notifyActivity,
	publicKey,
	pushConfig,
	requestedSubscription,
	sendTest,
	subscribe,
	unsubscribe
};
