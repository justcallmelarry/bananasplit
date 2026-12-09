/** Only same-origin paths are accepted as `next`, so sign-in can't be used as an open redirect. */
export function safeNext(next: string | null | undefined, fallback = '/groups'): string {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
		return fallback;
	}
	return next;
}

/** `/sign-in?next=<path>`, keeping slashes readable in the query string. */
export function signInUrl(next: string): string {
	return `/sign-in?next=${encodeURIComponent(next).replace(/%2F/gi, '/')}`;
}
