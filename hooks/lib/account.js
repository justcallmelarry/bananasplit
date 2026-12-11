/// <reference path="../../pocketbase/pb_data/types.d.ts" />

// Account-level actions that need more than the collection API (bananasplit#17). Contract:
// docs/api.md.

const { fieldErrors, jsonBody, transaction } = require(`${__hooks}/lib/http.js`);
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

/**
 * Removes the account in one transaction. In every group the user is in:
 *  - alone: the group is deleted with everything in it (nobody could restore it);
 *  - the owner of a group with others: the earliest-joined other member becomes the owner, then
 *    the user leaves;
 *  - otherwise they leave.
 * Leaving keeps their participant as a guest, so expenses and balances do not change.
 */
function deleteAccount(app, userId) {
	transaction(app, (txApp) => {
		const user = txApp.findRecordById('users', userId);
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

module.exports = { deleteAccount, requirePassword, signOutEverywhere };
