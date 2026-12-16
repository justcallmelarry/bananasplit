import { pb } from '../pocketbase.js';
import type { FormatChoice } from '../format-prefs.js';
import type { PushPrefsFields } from '../groups/push-prefs.js';

/** Saves the regional format, currency display and date formats on the signed-in user's account. */
export const saveFormatChoice = (userId: string, choice: FormatChoice) =>
	pb.collection('users').update(
		userId,
		{
			format_locale: choice.formatLocale,
			currency_display: choice.display,
			date_short: choice.dateShort,
			date_long: choice.dateLong
		},
		{ requestKey: null }
	);

/** Saves the interface language on the account. */
export const saveLocale = (userId: string, locale: string) =>
	pb.collection('users').update(userId, { locale }, { requestKey: null });

/** Saves notification defaults (bananasplit#159); the SDK stores the returned record. */
export const savePushDefaults = (userId: string, patch: Partial<PushPrefsFields>) =>
	pb.collection('users').update(userId, patch, { requestKey: null });

/** Saves the profile; the SDK stores the returned record, so `auth.user` follows. */
export const saveProfile = (userId: string, profile: { name: string }) =>
	pb.collection('users').update(userId, profile, { requestKey: null });

/** Mails a confirmation link to the new address; the address changes when it is opened. */
export const requestEmailChange = (newEmail: string) =>
	pb.collection('users').requestEmailChange(newEmail, { requestKey: null });

/**
 * Applies a mailed email change. Every session of the account ends, so sign in again after. Sent
 * by hand rather than with the SDK's `confirmEmailChange`, which also clears the stored session
 * when the token is this user's, and with it the mirror and the outbox on this device.
 */
export const confirmEmailChange = (token: string, password: string) =>
	pb.send('/api/collections/users/confirm-email-change', {
		method: 'POST',
		body: { token, password },
		requestKey: null
	});

/**
 * Sets a new password. The server ends every session of the account, this one included, so the
 * caller signs in again with the new password.
 */
export const changePassword = (
	userId: string,
	values: { currentPassword: string; password: string; passwordConfirm: string }
) =>
	pb.collection('users').update(
		userId,
		{
			oldPassword: values.currentPassword,
			password: values.password,
			passwordConfirm: values.passwordConfirm
		},
		{ requestKey: null }
	);

/** Ends every session of the account but this one, which gets a fresh token and stays signed in. */
export async function signOutEverywhere(password: string) {
	const { token } = await pb.send<{ token: string }>(
		'/api/bananasplit/account/sign-out-everywhere',
		{ method: 'POST', body: { password }, requestKey: null }
	);
	pb.authStore.save(token, pb.authStore.record);
}

/**
 * Schedules the account for deletion (docs/api.md): every session ends, a restore link is mailed
 * and the account can be restored until the returned date, `YYYY-MM-DD HH:MM:SS.mmmZ`.
 */
export const deleteAccount = (password: string) =>
	pb.send<{ deleteAt: string }>('/api/bananasplit/account', {
		method: 'DELETE',
		body: { password },
		requestKey: null
	});

/** Takes a scheduled account back, with the mailed token or the account's email and password. */
export const restoreAccount = (
	credentials: { token: string } | { email: string; password: string }
) =>
	pb.send('/api/bananasplit/account/restore', {
		method: 'POST',
		body: credentials,
		requestKey: null
	});
