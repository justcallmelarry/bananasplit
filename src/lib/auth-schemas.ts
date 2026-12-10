import * as z from 'zod';
import { PASSWORD, USER_NAME } from './rules.js';

/**
 * Auth form schemas. Messages are keys; each page maps them to its strings (and later to i18n).
 * Limits match the users collection (rules.ts).
 */
export const emailSchema = z.string().trim().min(1, 'emailRequired').pipe(z.email('emailInvalid'));

export const newPasswordSchema = z
	.string()
	.min(PASSWORD.min, 'passwordTooShort')
	.max(PASSWORD.max, 'passwordTooLong');

export const registerSchema = z
	.object({
		name: z.string().trim().min(USER_NAME.min, 'nameRequired').max(USER_NAME.max, 'nameTooLong'),
		email: emailSchema,
		password: newPasswordSchema,
		passwordConfirm: z.string()
	})
	.refine((v) => v.password === v.passwordConfirm, {
		message: 'passwordMismatch',
		path: ['passwordConfirm']
	});

export type RegisterValues = z.output<typeof registerSchema>;

/** The first message key per field, for showing one error under each input. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
	const errors: Record<string, string> = {};
	for (const issue of error.issues) {
		const key = String(issue.path[0] ?? '');
		errors[key] ??= issue.message;
	}
	return errors;
}
