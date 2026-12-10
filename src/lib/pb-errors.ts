import { ClientResponseError } from 'pocketbase';

/** PocketBase's per-field validation codes from a failed request, e.g. `{ email: 'validation_not_unique' }`. */
export function pbFieldCodes(err: unknown): Record<string, string> {
	if (!(err instanceof ClientResponseError)) return {};
	const data = err.response?.data ?? {};
	return Object.fromEntries(
		Object.entries(data)
			.filter(([, v]) => v && typeof v === 'object' && 'code' in v)
			.map(([field, v]) => [field, String((v as { code: unknown }).code)])
	);
}

/** No response at all: offline, DNS, CORS or an aborted request. */
export function isNetworkError(err: unknown): boolean {
	return err instanceof ClientResponseError ? err.status === 0 : err instanceof TypeError;
}

/** The server did not accept the session token. */
export function isAuthRejected(err: unknown): boolean {
	return err instanceof ClientResponseError && err.status === 401;
}

export function isRateLimited(err: unknown): boolean {
	return err instanceof ClientResponseError && err.status === 429;
}

/** A 400 from the server; for `authWithPassword` that means wrong email or password. */
export function isBadRequest(err: unknown): boolean {
	return err instanceof ClientResponseError && err.status === 400;
}

/** The HTTP status of a failed PocketBase request (0 when there was no response), else null. */
export function errorStatus(err: unknown): number | null {
	return err instanceof ClientResponseError ? err.status : null;
}
