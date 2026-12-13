const PROBE_ORIGIN = 'http://same-origin.invalid';

/**
 * Only same-origin paths are accepted as `next`, so sign-in can't be used as an open redirect.
 * The final check parses like the browser does, which strips tabs and newlines (`/\t/evil.test`
 * becomes `//evil.test`) and reads `\` as `/`.
 */
export function safeNext(next: string | null | undefined, fallback = '/groups'): string {
	if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
		return fallback;
	}
	try {
		return new URL(next, PROBE_ORIGIN).origin === PROBE_ORIGIN ? next : fallback;
	} catch {
		return fallback;
	}
}

function encode(value: string): string {
	return encodeURIComponent(value).replace(/%2F/gi, '/');
}

/**
 * `path` with a query string, keeping slashes readable. Empty values are left out, so an absent
 * `next` does not end up as `next=`.
 */
export function urlWith(path: string, params: Record<string, string | null | undefined>): string {
	const query = Object.entries(params)
		.filter((entry): entry is [string, string] => !!entry[1])
		.map(([key, value]) => `${key}=${encode(value)}`)
		.join('&');
	return query ? `${path}?${query}` : path;
}

/** `/sign-in?next=<path>`. */
export function signInUrl(next: string): string {
	return urlWith('/sign-in', { next });
}

/** `/verify-email?email=...&next=...`, where unverified users wait for their link. */
export function verifyEmailUrl(email: string | null | undefined, next?: string | null): string {
	return urlWith('/verify-email', { email, next });
}

const PENDING_NEXT_KEY = 'bananasplit:pending-next';

/**
 * Keeps `next` (e.g. an invite link) across the verification email, whose link cannot carry it.
 * Only works on the device that registered; elsewhere the user lands on the default page.
 */
export function rememberNext(next: string | null | undefined, storage: Storage = localStorage) {
	if (next && safeNext(next, '') !== '') storage.setItem(PENDING_NEXT_KEY, next);
}

/** The remembered `next`, cleared once read. */
export function takeNext(storage: Storage = localStorage): string | null {
	const next = storage.getItem(PENDING_NEXT_KEY);
	storage.removeItem(PENDING_NEXT_KEY);
	return next && safeNext(next, '') !== '' ? next : null;
}

/**
 * The address a mailed invitation carries (`/invite/<key>?email=<address>`), taken from `next`
 * to prefill sign-in and registration. Only a prefill: empty for anything that is not an invite
 * link or not an address, and the person can change it.
 */
export function emailFromNext(next: string | null | undefined): string {
	if (!next || safeNext(next, '') === '') return '';
	const url = new URL(next, PROBE_ORIGIN);
	if (!url.pathname.startsWith('/invite/')) return '';
	const email = (url.searchParams.get('email') ?? '').trim();
	return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}
