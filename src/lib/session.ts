import { ClientResponseError, getTokenPayload } from 'pocketbase';

/** How long a session may go without reaching the server before a focus triggers a refresh. */
export const SESSION_REFRESH_MS = 15 * 60 * 1000;

export function refreshDue(lastRefreshAt: number, now: number): boolean {
	return now - lastRefreshAt >= SESSION_REFRESH_MS;
}

export type RefreshFailure = 'network' | 'rejected' | 'gone' | 'server';

/**
 * What a failed `authRefresh` means for the stored session. Only the server saying the token is
 * not accepted (401/403) or the account no longer exists (404) says anything about the session;
 * no response, a 5xx or a rate limit say nothing and leave it alone.
 */
export function classifyRefreshFailure(err: unknown): RefreshFailure {
	if (!(err instanceof ClientResponseError)) return 'network';
	if (err.status === 0) return 'network';
	if (err.status === 401 || err.status === 403) return 'rejected';
	if (err.status === 404) return 'gone';
	return 'server';
}

/** Whether the JWT's `exp` has passed. A token that can't be read counts as expired. */
export function isTokenExpired(token: string, nowMs: number): boolean {
	const exp = getTokenPayload(token).exp;
	return typeof exp !== 'number' || exp * 1000 <= nowMs;
}
