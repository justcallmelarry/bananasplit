/** How long a session may go without reaching the server before a focus triggers a refresh. */
export const SESSION_REFRESH_MS = 15 * 60 * 1000;

export function refreshDue(lastRefreshAt: number, now: number): boolean {
	return now - lastRefreshAt >= SESSION_REFRESH_MS;
}
