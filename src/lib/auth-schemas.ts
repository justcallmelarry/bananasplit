import './zod-config.js';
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

/** Sign-in checks presence only: length rules are for new passwords, the server decides the rest. */
export const signInSchema = z.object({
	email: emailSchema,
	password: z.string().min(1, 'passwordRequired')
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
	.object({ password: newPasswordSchema, passwordConfirm: z.string() })
	.refine((v) => v.password === v.passwordConfirm, {
		message: 'passwordMismatch',
		path: ['passwordConfirm']
	});

export const profileSchema = z.object({
	name: z.string().trim().min(USER_NAME.min, 'nameRequired').max(USER_NAME.max, 'nameTooLong'),
	locale: z.string()
});

export const emailChangeSchema = z.object({ newEmail: emailSchema });

export const changePasswordSchema = z
	.object({
		currentPassword: z.string().min(1, 'passwordRequired'),
		password: newPasswordSchema,
		passwordConfirm: z.string()
	})
	.refine((v) => v.password === v.passwordConfirm, {
		message: 'passwordMismatch',
		path: ['passwordConfirm']
	});

/** An action that asks for the password again: only its presence is checked here. */
export const confirmPasswordSchema = z.object({
	password: z.string().min(1, 'passwordRequired')
});
