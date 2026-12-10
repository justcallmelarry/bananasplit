import { ClientResponseError, type RecordModel } from 'pocketbase';
import { pb } from './pocketbase.js';

export type User = RecordModel & {
	email: string;
	name: string;
	verified: boolean;
	locale?: string;
	format_locale?: string;
	currency_display?: 'symbol' | 'code';
};

export type RefreshResult = 'ok' | 'offline' | 'signed-out';

class Auth {
	user = $state<User | null>(pb.authStore.record as User | null);
	token = $state(pb.authStore.token);

	constructor() {
		pb.authStore.onChange((token, record) => {
			this.token = token;
			this.user = record as User | null;
		});
	}

	/** A stored session exists. It may be expired or revoked; `refresh()` finds out when online. */
	get hasSession() {
		return this.token !== '' && this.user !== null;
	}

	get verified() {
		return this.user?.verified === true;
	}

	/**
	 * Refreshes the session with the server. Network and server failures keep the stored session
	 * (offline is not signed out); only an auth rejection clears it.
	 */
	async refresh(): Promise<RefreshResult> {
		if (!this.hasSession) return 'signed-out';
		try {
			await pb.collection('users').authRefresh();
			return 'ok';
		} catch (err) {
			if (err instanceof ClientResponseError && [401, 403, 404].includes(err.status)) {
				pb.authStore.clear();
				return 'signed-out';
			}
			return 'offline';
		}
	}

	/**
	 * Creates an unverified account, signs it in (the guard then keeps it on /verify-email) and
	 * mails the verification link. A failed mail request does not fail registration: the user can
	 * resend from /verify-email.
	 */
	async register(values: {
		name: string;
		email: string;
		password: string;
		passwordConfirm: string;
	}) {
		const users = pb.collection('users');
		await users.create({ ...values, emailVisibility: false });
		await users.authWithPassword(values.email, values.password);
		await users.requestVerification(values.email).catch(() => {});
	}

	async requestVerification(email: string) {
		await pb.collection('users').requestVerification(email);
	}

	/**
	 * Verifies the email behind a mailed token. Works signed out and on another device; when the
	 * token belongs to the signed-in user, the SDK marks the stored record verified.
	 */
	async confirmVerification(token: string) {
		await pb.collection('users').confirmVerification(token);
	}

	signOut() {
		pb.authStore.clear();
	}
}

export const auth = new Auth();
