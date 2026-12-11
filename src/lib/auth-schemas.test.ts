import { describe, expect, it } from 'vitest';
import type * as z from 'zod';
import {
	changePasswordSchema,
	confirmPasswordSchema,
	emailChangeSchema,
	forgotPasswordSchema,
	profileSchema,
	registerSchema,
	resetPasswordSchema,
	signInSchema
} from './auth-schemas.js';
import { fieldErrors } from './form-errors.js';

const valid = {
	name: 'Alice',
	email: 'alice@example.com',
	password: 'correct-horse',
	passwordConfirm: 'correct-horse'
};

function errors(values: Partial<typeof valid>) {
	const result = registerSchema.safeParse({ ...valid, ...values });
	return result.success ? {} : fieldErrors(result.error);
}

describe('registerSchema', () => {
	it('accepts valid input and trims name and email', () => {
		const parsed = registerSchema.parse({
			...valid,
			name: ' Alice ',
			email: ' alice@example.com '
		});
		expect(parsed.name).toBe('Alice');
		expect(parsed.email).toBe('alice@example.com');
	});

	it.each([
		[{ name: '  ' }, { name: 'nameRequired' }],
		[{ name: 'x'.repeat(51) }, { name: 'nameTooLong' }],
		[{ email: '' }, { email: 'emailRequired' }],
		[{ email: 'alice' }, { email: 'emailInvalid' }],
		[{ password: 'short', passwordConfirm: 'short' }, { password: 'passwordTooShort' }],
		[
			{ password: 'x'.repeat(72), passwordConfirm: 'x'.repeat(72) },
			{ password: 'passwordTooLong' }
		],
		[{ passwordConfirm: 'different' }, { passwordConfirm: 'passwordMismatch' }]
	])('reports %j as %j', (values, expected) => {
		expect(errors(values)).toEqual(expected);
	});

	it('accepts the password length limits 8 and 71', () => {
		expect(errors({ password: 'x'.repeat(8), passwordConfirm: 'x'.repeat(8) })).toEqual({});
		expect(errors({ password: 'x'.repeat(71), passwordConfirm: 'x'.repeat(71) })).toEqual({});
	});
});

describe('signInSchema', () => {
	const errors = (values: Record<string, string>) => {
		const result = signInSchema.safeParse(values);
		return result.success ? {} : fieldErrors(result.error);
	};

	it('requires an email and a password', () => {
		expect(errors({ email: ' ', password: '' })).toEqual({
			email: 'emailRequired',
			password: 'passwordRequired'
		});
	});

	it('accepts any non-empty password and trims the email', () => {
		const result = signInSchema.parse({ email: ' a@b.test ', password: 'x' });
		expect(result).toEqual({ email: 'a@b.test', password: 'x' });
	});

	it('rejects a malformed email', () => {
		expect(errors({ email: 'nope', password: 'x' })).toEqual({ email: 'emailInvalid' });
	});
});

describe('forgotPasswordSchema', () => {
	const check = (email: string) => {
		const result = forgotPasswordSchema.safeParse({ email });
		return result.success ? {} : fieldErrors(result.error);
	};

	it('accepts an address, trimmed', () => {
		expect(forgotPasswordSchema.parse({ email: ' a@example.com ' }).email).toBe('a@example.com');
	});

	it('asks for a valid address', () => {
		expect(check('  ')).toEqual({ email: 'emailRequired' });
		expect(check('nope')).toEqual({ email: 'emailInvalid' });
	});
});

describe('resetPasswordSchema', () => {
	const check = (password: string, passwordConfirm: string) => {
		const result = resetPasswordSchema.safeParse({ password, passwordConfirm });
		return result.success ? {} : fieldErrors(result.error);
	};

	it('accepts matching passwords of 8 to 71 characters', () => {
		expect(check('12345678', '12345678')).toEqual({});
		expect(check('x'.repeat(71), 'x'.repeat(71))).toEqual({});
	});

	it('rejects short, long and mismatched passwords', () => {
		expect(check('short', 'short')).toEqual({ password: 'passwordTooShort' });
		expect(check('x'.repeat(72), 'x'.repeat(72))).toEqual({ password: 'passwordTooLong' });
		expect(check('12345678', '12345679')).toEqual({ passwordConfirm: 'passwordMismatch' });
	});
});

describe('account schemas', () => {
	const errorsOf = (schema: z.ZodType, value: unknown) => {
		const result = schema.safeParse(value);
		return result.success ? {} : fieldErrors(result.error);
	};

	it('profile trims the name and limits it to 50 characters', () => {
		expect(profileSchema.parse({ name: '  Ada  ', locale: 'en' })).toEqual({
			name: 'Ada',
			locale: 'en'
		});
		expect(errorsOf(profileSchema, { name: '   ', locale: 'en' })).toEqual({
			name: 'nameRequired'
		});
		expect(errorsOf(profileSchema, { name: 'x'.repeat(51), locale: 'en' })).toEqual({
			name: 'nameTooLong'
		});
	});

	it('an email change needs a valid address', () => {
		expect(emailChangeSchema.parse({ newEmail: ' a@b.co ' })).toEqual({ newEmail: 'a@b.co' });
		expect(errorsOf(emailChangeSchema, { newEmail: '' })).toEqual({ newEmail: 'emailRequired' });
		expect(errorsOf(emailChangeSchema, { newEmail: 'nope' })).toEqual({ newEmail: 'emailInvalid' });
	});

	it('a password change needs the current password and a matching new one', () => {
		const ok = {
			currentPassword: 'old-password',
			password: 'new-password',
			passwordConfirm: 'new-password'
		};
		expect(changePasswordSchema.safeParse(ok).success).toBe(true);
		expect(errorsOf(changePasswordSchema, { ...ok, currentPassword: '' })).toEqual({
			currentPassword: 'passwordRequired'
		});
		expect(
			errorsOf(changePasswordSchema, { ...ok, password: 'short', passwordConfirm: 'short' })
		).toEqual({
			password: 'passwordTooShort'
		});
		expect(errorsOf(changePasswordSchema, { ...ok, passwordConfirm: 'different-one' })).toEqual({
			passwordConfirm: 'passwordMismatch'
		});
	});

	it('a confirmation only checks that a password was typed', () => {
		expect(confirmPasswordSchema.safeParse({ password: 'x' }).success).toBe(true);
		expect(errorsOf(confirmPasswordSchema, { password: '' })).toEqual({
			password: 'passwordRequired'
		});
	});
});
