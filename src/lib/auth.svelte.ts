import { getTokenPayload, type RecordModel } from 'pocketbase';
import { pb } from './pocketbase.js';
import { classifyRefreshFailure, isTokenExpired, refreshDue } from './session.js';

export type User = RecordModel & {
	email: string;
	name: string;
	verified: boolean;
	locale?: string;
	format_locale?: string;
	currency_display?: 'symbol' | 'code';
	date_short?: string;
	date_long?: string;
	/** Notification defaults for groups without their own set (bananasplit#159). */
	push_expenses_mine_off?: boolean;
	push_expenses_others_off?: boolean;
	push_reimbursements_mine_off?: boolean;
	push_reimbursements_others_on?: boolean;
	push_members_off?: boolean;
};

/**
 * Asks the server for a fresh token and stores it. The SDK's `authRefresh` saves whatever body it
 * gets, and when the page is being navigated away a 200 can arrive with an unreadable body, which
 * it reads as `{}` and saves as an empty session: the user is signed out by a reload. A response
 * without a token and a record is therefore treated as no answer.
 */
async function refreshStoredSession(): Promise<void> {
	const answer = await pb.send<{ token?: string; record?: User }>(
		'/api/collections/users/auth-refresh',
		{ method: 'POST', requestKey: null }
	);
	if (!answer?.token || !answer.record) throw new TypeError('Incomplete auth-refresh answer');
	pb.authStore.save(answer.token, answer.record);
}

export type RefreshResult = 'ok' | 'offline' | 'reauth' | 'signed-out';

class Auth {
	user = $state<User | null>(pb.authStore.record as User | null);
	token = $state(pb.authStore.token);
	/**
	 * The server refused the stored token (expired, revoked, password changed). The session and
	 * the local data stay; the user signs in again with a password to carry on syncing.
	 */
	rejected = $state(false);
	/** Asks the re-authentication dialog to open; closing it does not clear `rejected`. */
	reauthPrompt = $state(false);
	/** The stored token's `exp` has passed, which the server learns of only when we are online. */
	tokenExpired = $state(false);
	/** When the session last reached the server; 0 means not since the app started. */
	private lastRefreshAt = 0;
	private readonly recoveredListeners = new Set<() => void>();

	constructor() {
		this.checkExpiry();
		pb.authStore.onChange((token, record) => {
			this.token = token;
			this.user = record as User | null;
			if (token === '') this.reset();
			else this.checkExpiry();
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
	 * The stored session cannot sync: the server refused it, or its token has expired. Everything
	 * already on the device stays readable and editable; only talking to the server waits for a
	 * new sign-in.
	 */
	get needsReauth() {
		return this.hasSession && (this.rejected || this.tokenExpired);
	}

	/** Re-reads the token's expiry; called on load, on sign-in and from the connectivity heartbeat. */
	checkExpiry(now = Date.now()) {
		this.tokenExpired = this.token !== '' && isTokenExpired(this.token, now);
	}

	/**
	 * Refreshes the session with the server. Having no answer, a 5xx or a rate limit keeps the
	 * stored session: offline is not signed out. A 401/403 marks it for re-authentication and
	 * keeps it, so nothing on the device is lost; only a 404 (the account is gone) clears it.
	 */
	async refresh(): Promise<RefreshResult> {
		if (!this.hasSession) return 'signed-out';
		const wasStale = this.needsReauth;
		try {
			await refreshStoredSession();
			this.confirm(wasStale);
			return 'ok';
		} catch (err) {
			const failure = classifyRefreshFailure(err);
			if (failure === 'rejected') return this.reject();
			if (failure === 'gone') {
				pb.authStore.clear();
				return 'signed-out';
			}
			return 'offline';
		}
	}

	/** Marks the session as refused by the server, for a refresh or a sync that was told so. */
	reject(): RefreshResult {
		if (!this.hasSession) return 'signed-out';
		this.rejected = true;
		this.reauthPrompt = true;
		return 'reauth';
	}

	/**
	 * Signs the same user in again with their password, keeping the local mirror and outbox.
	 * `email` is for the moment the address itself has just changed.
	 */
	async reauthenticate(password: string, email = this.user?.email) {
		if (!email) throw new Error('Not signed in');
		const wasStale = this.needsReauth;
		// The stale token must not be sent: the server answers 401 to any request that carries one,
		// even a sign-in.
		await pb.collection('users').authWithPassword(email, password, {
			requestKey: null,
			headers: { Authorization: '' }
		});
		this.confirm(wasStale);
	}

	/** `listener` runs when a session that could not sync (rejected or expired) works again. */
	onRecovered(listener: () => void): () => void {
		this.recoveredListeners.add(listener);
		return () => this.recoveredListeners.delete(listener);
	}

	/** `wasStale`: whether the session could not sync before this call, which also saves the token. */
	private confirm(wasStale = false) {
		this.lastRefreshAt = Date.now();
		this.rejected = false;
		this.reauthPrompt = false;
		this.checkExpiry();
		if (wasStale) for (const listener of this.recoveredListeners) listener();
	}

	private reset() {
		this.lastRefreshAt = 0;
		this.rejected = false;
		this.reauthPrompt = false;
		this.tokenExpired = false;
	}

	/** `refresh()` unless the session reached the server within `SESSION_REFRESH_MS`. */
	async refreshIfStale(now = Date.now()): Promise<RefreshResult> {
		if (!this.hasSession) return 'signed-out';
		return refreshDue(this.lastRefreshAt, now) ? this.refresh() : 'ok';
	}

	/** Signs in with email and password; the caller checks `verified` to decide where to go. */
	async signIn(email: string, password: string) {
		await pb.collection('users').authWithPassword(email, password);
		this.confirm();
	}

	/**
	 * Creates an account, signs it in and, unless the server already verified it (it does when
	 * REQUIRE_EMAIL_VERIFICATION is off), mails the verification link; the guard then keeps it on
	 * /verify-email. A failed mail request does not fail registration: the user can resend from
	 * /verify-email.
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
		this.confirm();
		// A server that does not require verification creates the account verified.
		if (!this.verified) await users.requestVerification(values.email).catch(() => {});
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

	/**
	 * Mails a reset link. The server answers the same for an address it does not know, so the
	 * caller must not tell the two apart either.
	 */
	async requestPasswordReset(email: string) {
		await pb.collection('users').requestPasswordReset(email);
	}

	/**
	 * Sets a new password from a mailed token; every existing session of the account ends. Sent by
	 * hand because the SDK's `confirmPasswordReset` also clears the stored session when the token is
	 * this user's, and with it the mirror and the outbox on this device. When this device is signed
	 * in as that account it signs in again at once with the new password and answers `'kept'`;
	 * should that fail, the session is marked for re-authentication, which also keeps the data.
	 */
	async confirmPasswordReset(
		token: string,
		password: string,
		passwordConfirm: string
	): Promise<'kept' | 'done'> {
		await pb.send('/api/collections/users/confirm-password-reset', {
			method: 'POST',
			body: { token, password, passwordConfirm },
			requestKey: null
		});
		const claims = getTokenPayload(token) as { id?: string };
		if (!this.hasSession || !this.user || claims.id !== this.user.id) return 'done';
		try {
			await this.reauthenticate(password);
			return 'kept';
		} catch {
			this.reject();
			return 'done';
		}
	}

	signOut() {
		pb.authStore.clear();
	}
}

export const auth = new Auth();
