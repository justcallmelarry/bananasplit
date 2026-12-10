import { describe, expect, it } from 'vitest';
import { fieldErrors, registerSchema } from './auth-schemas.js';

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
