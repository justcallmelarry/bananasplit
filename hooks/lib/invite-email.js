/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Invitations by email (bananasplit#114). The mail carries the group's existing invite link, so
// whoever opens it joins through the normal invite route, with or without an account. Nothing in
// the answer tells whether the address has an account. Contract: docs/api.md.

const { fieldErrors, jsonBody } = require(`${__hooks}/lib/http.js`);

/** Mails one user may send in a day. */
const DAILY_LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The rows only exist to enforce the two limits above, so a day plus slack is plenty. */
const KEEP_MS = 2 * DAY_MS;
const MAX_ADDRESS = 254;
const ADDRESS = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

const dateValue = (ms) => new Date(ms).toISOString().replace('T', ' ');

/** Turned on by the same SMTP setting the account mails need. */
function inviteEmailEnabled(app) {
	return app.settings().smtp.enabled === true;
}

function escapeHtml(text) {
	return String(text)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

/** One line without control characters, for a subject. */
const oneLine = (text) =>
	String(text)
		.replace(/[\u0000-\u001f\u007f]+/g, ' ')
		.trim();

/** The address from the body, or a 400 `email: emailInvalid`. */
function requestedAddress(e) {
	const { email } = jsonBody(e);
	const address = typeof email === 'string' ? email.trim() : '';
	if (address === '' || address.length > MAX_ADDRESS || !ADDRESS.test(address)) {
		throw fieldErrors({ email: 'emailInvalid' });
	}
	return address;
}

const hashOf = (address) => $security.sha256(address.toLowerCase());

function isMember(app, group, address) {
	const members = group.getStringSlice('members');
	return app
		.findAllRecords('users', $dbx.exp('LOWER(email) = {:e}', { e: address.toLowerCase() }))
		.some((user) => members.includes(user.id));
}

function sentSince(app, filter, params, now) {
	return app.countRecords(
		'invite_mails',
		$dbx.exp(`${filter} AND created > {:since}`, { ...params, since: dateValue(now - DAY_MS) })
	);
}

function mailMessage(app, group, inviter, address) {
	const meta = app.settings().meta;
	const link = `${meta.appURL}/invite/${group.getString('invite_key')}?email=${encodeURIComponent(address)}`;
	const who = oneLine(inviter.getString('name')) || 'Someone';
	const name = oneLine(group.getString('name'));
	return new MailerMessage({
		from: { address: meta.senderAddress, name: meta.senderName },
		to: [{ address }],
		subject: `${who} invited you to ${name} on ${meta.appName}`,
		html: [
			'<p>Hello,</p>',
			`<p><b>${escapeHtml(who)}</b> invited you to the group <b>${escapeHtml(name)}</b> on ${escapeHtml(meta.appName)}, where friends split expenses.</p>`,
			`<p><a class="btn" href="${escapeHtml(link)}" target="_blank" rel="noopener">Open the invitation</a></p>`,
			`<p>Or open this link: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
			'<p>If you already have an account, sign in; otherwise create one first. Either way you land on the invitation and can join the group.</p>',
			`<p><i>If you do not know ${escapeHtml(who)}, you can ignore this email.</i></p>`,
			`<p>Thanks,<br/>${escapeHtml(meta.appName)}</p>`
		].join('\n'),
		text: [
			'Hello,',
			'',
			`${who} invited you to the group ${name} on ${meta.appName}, where friends split expenses.`,
			'',
			`Open the invitation: ${link}`,
			'',
			'If you already have an account, sign in; otherwise create one first. Either way you land on the invitation and can join the group.',
			'',
			`If you do not know ${who}, you can ignore this email.`,
			'',
			'Thanks,',
			meta.appName
		].join('\n')
	});
}

/**
 * Mails the group's invite link to `address` for `inviter`. Sends nothing, and answers the same,
 * when the address already belongs to a member or got a mail for this group in the last day. A
 * user who sent `DAILY_LIMIT` mails in the last day gets 429 `limit: dailyLimit`; a mail server
 * that refuses gets 502 `mail: sendFailed`, and the attempt is not counted.
 */
function sendInviteEmail(app, group, inviter, address, now = Date.now()) {
	const hash = hashOf(address);
	if (isMember(app, group, address)) return;
	if (sentSince(app, '`group` = {:g} AND email_hash = {:h}', { g: group.id, h: hash }, now) > 0) {
		return;
	}
	if (sentSince(app, 'user = {:u}', { u: inviter.id }, now) >= DAILY_LIMIT) {
		throw new ApiError(429, 'You have sent too many invitations today. Try again tomorrow.', {
			limit: new ValidationError('dailyLimit', 'dailyLimit')
		});
	}
	try {
		app.newMailClient().send(mailMessage(app, group, inviter, address));
	} catch (err) {
		app.logger().error('invite mail failed', 'group', group.id, 'error', String(err));
		throw new ApiError(502, 'The invitation could not be sent.', {
			mail: new ValidationError('sendFailed', 'sendFailed')
		});
	}
	const row = new Record(app.findCollectionByNameOrId('invite_mails'));
	row.set('group', group.id);
	row.set('user', inviter.id);
	row.set('email_hash', hash);
	app.save(row);
}

/** Deletes the rows older than `KEEP_MS`; returns how many. */
function purgeInviteMails(app, now = Date.now()) {
	const old = app.findRecordsByFilter('invite_mails', 'created < {:before}', '', 0, 0, {
		before: dateValue(now - KEEP_MS)
	});
	for (const row of old) app.delete(row);
	return old.length;
}

module.exports = {
	DAILY_LIMIT,
	inviteEmailEnabled,
	purgeInviteMails,
	requestedAddress,
	sendInviteEmail
};
