import { pb } from '#lib/pocketbase.js';

/** Re-ask this long before the token runs out, so an image loading now still has a valid one. */
const MARGIN_SECONDS = 20;

type Held = { user: string; token: string; expiresAt: number };

let held: Held | null = null;
let pending: Promise<string> | null = null;

/** The `exp` claim of a JWT in milliseconds, or 0 when it cannot be read. */
export function tokenExpiry(token: string): number {
	try {
		const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
		const exp = Number(JSON.parse(atob(payload)).exp);
		return Number.isFinite(exp) ? exp * 1000 : 0;
	} catch {
		return 0;
	}
}

export const isFresh = (expiresAt: number, now: number) => expiresAt - now > MARGIN_SECONDS * 1000;

/**
 * The token protected files are fetched with (`?token=`). PocketBase issues them for a couple of
 * minutes, so one is kept and shared until shortly before it expires. `force` skips the kept one,
 * for an image that failed with it.
 */
export function fileToken(force = false): Promise<string> {
	const user = pb.authStore.record?.id ?? '';
	if (!force && held && held.user === user && isFresh(held.expiresAt, Date.now())) {
		return Promise.resolve(held.token);
	}
	pending ??= pb.files
		.getToken({ requestKey: null })
		.then((token) => {
			held = { user, token, expiresAt: tokenExpiry(token) };
			return token;
		})
		.finally(() => {
			pending = null;
		});
	return pending;
}

export function forgetFileToken(): void {
	held = null;
}
