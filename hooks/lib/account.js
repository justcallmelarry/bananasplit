/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Account-level actions that need more than the collection API (bananasplit#17, #103). Deleting
// an account only schedules it: `users.delete_at` is a grace period away (the same
// GROUP_DELETION_GRACE_DAYS as groups), the account cannot sign in, and a mailed link or the
// password restores it until the daily purge removes it. Contract: docs/api.md.

const { escapeHtml, layoutMessage } = require(`${__hooks}/lib/email.js`);
const { fieldErrors, jsonBody, transaction } = require(`${__hooks}/lib/http.js`);
const { DAY_MS, dateValue, graceDays } = require(`${__hooks}/lib/group-deletion.js`);
const { logMember, memberLeaves, memberName } = require(`${__hooks}/lib/members.js`);

/** Throws the field error the client shows under the password field unless the body's password is right. */
function requirePassword(e) {
	const { password } = jsonBody(e);
	if (typeof password !== 'string' || password === '' || !e.auth.validatePassword(password)) {
		throw fieldErrors({ password: 'wrongPassword' });
	}
}

/**
 * Invalidates every token of the user, and returns a fresh one for the device that asked, so it
 * stays signed in and keeps its offline data. Tokens are stateless JWTs signed with the user's
 * `tokenKey`; a new key makes all earlier ones fail verification.
 */
function signOutEverywhere(app, userId) {
	return transaction(app, (txApp) => {
		const user = txApp.findRecordById('users', userId);
		user.refreshTokenKey();
		txApp.save(user);
		return user.newAuthToken();
	});
}

const RESTORE_TOKEN_TYPE = 'restoreAccount';

function restoreKey(user) {
	return `${user.tokenKey()}:${RESTORE_TOKEN_TYPE}`;
}

function deleteAtMs(user) {
	return Date.parse(user.getString('delete_at').replace(' ', 'T'));
}

/** The deletion date of a scheduled account, otherwise null. */
function scheduledDeletion(user) {
	return user.getDateTime('delete_at').isZero() ? null : user.getString('delete_at');
}

function conflict(message, code) {
	return new ApiError(409, message, { account: new ValidationError(code, code) });
}

/**
 * Schedules the account's deletion a grace period away and ends every session, which also makes
 * the restore link in the mail it returns work: it is signed with the new `tokenKey`. Already
 * scheduled accounts keep their date. Returns `{ deleteAt, token }`.
 */
function scheduleDeletion(app, userId, now = Date.now()) {
	return transaction(app, (txApp) => {
		const user = txApp.findRecordById('users', userId);
		if (!scheduledDeletion(user)) {
			user.set('delete_at', dateValue(now + graceDays() * DAY_MS));
			user.refreshTokenKey();
			txApp.save(user);
		}
		const lifetime = Math.max(1, Math.ceil((deleteAtMs(user) - now) / 1000));
		return {
			deleteAt: user.getString('delete_at'),
			token: $security.createJWT(
				{ id: user.id, type: RESTORE_TOKEN_TYPE },
				restoreKey(user),
				lifetime
			)
		};
	});
}

/** Mails the restore link; a failure is logged and does not undo the scheduling. */
function mailRestoreLink(app, userId, deleteAt, token) {
	const user = app.findRecordById('users', userId);
	const meta = app.settings().meta;
	const link = `${meta.appURL}/restore-account/${token}`;
	const day = deleteAt.slice(0, 10);
	try {
		app.newMailClient().send(
			layoutMessage(app, {
				to: user.email(),
				subject: `Your ${meta.appName} account is scheduled for deletion`,
				fragment: [
					'<h1>Your account will be deleted</h1>',
					`<p>Your ${escapeHtml(meta.appName)} account will be deleted on <b>${day}</b>. Until then you cannot sign in. To keep it, restore it before that day.</p>`,
					`<p><a class="btn" href="${escapeHtml(link)}">Restore my account</a></p>`,
					`<p class="link">Or open this link: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>`,
					'<p class="note">You can also restore it by signing in with your password.</p>'
				].join('\n')
			})
		);
	} catch (err) {
		app.logger().error('account deletion mail failed', 'user', userId, 'error', String(err));
	}
}

/**
 * Takes a scheduled account back. 409 `expired` once the date has passed, even if the purge has
 * not run. An account that is not scheduled stays as it is. Sets a new `tokenKey`, so the mailed
 * link works once.
 */
function restoreAccount(app, userId, now = Date.now()) {
	transaction(app, (txApp) => {
		const user = txApp.findRecordById('users', userId);
		if (!scheduledDeletion(user)) return;
		if (deleteAtMs(user) <= now) {
			throw conflict(
				'This account is past its deletion date and can no longer be restored.',
				'expired'
			);
		}
		user.set('delete_at', '');
		user.refreshTokenKey();
		txApp.save(user);
	});
}

/** The user a restore link is for, or null when the link is garbage, tampered with or used. */
function userForRestoreToken(app, token) {
	try {
		const { id } = $security.parseUnverifiedJWT(token);
		const user = app.findRecordById('users', String(id));
		const claims = $security.parseJWT(token, restoreKey(user));
		return claims.type === RESTORE_TOKEN_TYPE && scheduledDeletion(user) ? user : null;
	} catch (_) {
		return null;
	}
}

/** Resolves who a restore request is for: a mailed `token`, or `email` and `password`. */
function restoreSubject(app, body) {
	if (typeof body.token === 'string' && body.token) {
		const user = userForRestoreToken(app, body.token);
		if (!user) throw fieldErrors({ token: 'invalidToken' });
		return user;
	}
	let user = null;
	if (typeof body.email === 'string' && typeof body.password === 'string') {
		try {
			user = app.findAuthRecordByEmail('users', body.email);
		} catch (_) {
			user = null;
		}
	}
	if (!user || !user.validatePassword(body.password)) {
		throw fieldErrors({ password: 'wrongPassword' });
	}
	return user;
}

/**
 * Removes the account in one transaction. In every group the user is in:
 *  - alone: the group is deleted with everything in it (nobody could restore it);
 *  - the owner of a group with others: the earliest-joined other member becomes the owner, then
 *    the user leaves;
 *  - otherwise they leave.
 * Leaving keeps their participant as a guest, so expenses and balances do not change.
 * With `dueAt`, nothing happens unless the account is still scheduled and due by then.
 */
function deleteAccount(app, userId, dueAt) {
	transaction(app, (txApp) => {
		const user = txApp.findRecordById('users', userId);
		if (dueAt !== undefined && (!scheduledDeletion(user) || deleteAtMs(user) > dueAt)) return;
		const groups = txApp.findRecordsByFilter('groups', 'members.id ?= {:u}', 'created', 0, 0, {
			u: userId
		});
		for (const found of groups) {
			const group = txApp.findRecordById('groups', found.id);
			const others = group.getStringSlice('members').filter((id) => id !== userId);
			if (others.length === 0) {
				txApp.delete(group);
				continue;
			}
			if (group.getString('owner') === userId) {
				logMember(
					txApp,
					group,
					userId,
					'OWNERSHIP_TRANSFERRED',
					memberName(txApp, group, others[0])
				);
				group.set('owner', others[0]);
			}
			memberLeaves(txApp, group, userId);
		}
		txApp.delete(user);
	});
}

/**
 * Deletes the accounts whose date has passed, each in its own transaction so one that fails stays
 * for the next run. Returns `{ purged, failed }` with user ids.
 */
function purgeDeletedAccounts(app, now = Date.now()) {
	const logger = app.logger();
	const due = app.findRecordsByFilter(
		'users',
		'delete_at != "" && delete_at <= {:now}',
		'delete_at',
		0,
		0,
		{ now: dateValue(now) }
	);
	const purged = [];
	const failed = [];
	for (const found of due) {
		try {
			deleteAccount(app, found.id, now);
			purged.push(found.id);
		} catch (err) {
			failed.push(found.id);
			logger.error('account purge failed', 'user', found.id, 'error', String(err));
		}
	}
	if (due.length) {
		logger.info('deleted accounts purged', 'due', due.length, 'purged', purged.length);
	}
	return { purged, failed };
}

module.exports = {
	deleteAccount,
	mailRestoreLink,
	purgeDeletedAccounts,
	requirePassword,
	restoreAccount,
	restoreSubject,
	scheduledDeletion,
	scheduleDeletion,
	signOutEverywhere
};
