import { ClientResponseError, type RecordModel } from 'pocketbase';
import { pb } from './pocketbase.js';
import { refreshDue } from './session.js';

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
	/** When the session last reached the server; 0 means not since the app started. */
	private lastRefreshAt = 0;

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
			this.lastRefreshAt = Date.now();
			return 'ok';
		} catch (err) {
			if (err instanceof ClientResponseError && [401, 403, 404].includes(err.status)) {
				pb.authStore.clear();
				return 'signed-out';
			}
			return 'offline';
		}
	}

	/** `refresh()` unless the session reached the server within `SESSION_REFRESH_MS`. */
	async refreshIfStale(now = Date.now()): Promise<RefreshResult> {
		if (!this.hasSession) return 'signed-out';
		return refreshDue(this.lastRefreshAt, now) ? this.refresh() : 'ok';
	}

	/** Signs in with email and password; the caller checks `verified` to decide where to go. */
	async signIn(email: string, password: string) {
		await pb.collection('users').authWithPassword(email, password);
		this.lastRefreshAt = Date.now();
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
		this.lastRefreshAt = Date.now();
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
