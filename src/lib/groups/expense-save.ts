import type { FieldErrors } from '../form-errors.js';
import { errorStatus, isBadRequest, pbFieldCodes } from '../pb-errors.js';

/** The server's field errors from a rejected expense write, or null for any other failure. */
export function serverFieldErrors(err: unknown): FieldErrors | null {
	if (!isBadRequest(err)) return null;
	const codes = pbFieldCodes(err);
	return Object.keys(codes).length > 0 ? codes : null;
}

/**
 * A create answered 409 because the expense's client-minted id exists: an earlier attempt that
 * was cut off after the server saved it. The expense is there, so the create has succeeded.
 */
export function isAlreadySaved(err: unknown): boolean {
	return errorStatus(err) === 409 && pbFieldCodes(err).id === 'taken';
}
