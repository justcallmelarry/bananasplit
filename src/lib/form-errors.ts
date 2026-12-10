import type * as z from 'zod';

/** Field path (dot-joined, e.g. `participants.2.name`) to an i18n message key. */
export type FieldErrors = Record<string, string>;

/**
 * The first message key per field path. zod's own type errors ("Invalid input: ...", and
 * "Invalid option: ..." for enums) become `invalid`, the key the server validators use for the
 * same thing.
 */
export function fieldErrors(error: z.ZodError): FieldErrors {
	const errors: FieldErrors = {};
	for (const issue of error.issues) {
		const path = issue.path.map(String).join('.');
		errors[path] ??= /^Invalid (input|option)/.test(issue.message) ? 'invalid' : issue.message;
	}
	return errors;
}
