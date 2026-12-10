import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { isAlreadySaved, serverFieldErrors } from './expense-save.js';

const pbError = (status: number, data: unknown = {}) =>
	new ClientResponseError({ status, response: { status, message: 'x', data } });
const code = (value: string) => ({ code: value, message: value });

describe('serverFieldErrors', () => {
	it('maps a 400 to its field codes', () => {
		expect(
			serverFieldErrors(pbError(400, { title: code('min2'), 'paidFor.1.shares': code('invalid') }))
		).toEqual({ title: 'min2', 'paidFor.1.shares': 'invalid' });
	});

	it('is null for a 400 without fields and for other failures', () => {
		expect(serverFieldErrors(pbError(400))).toBeNull();
		expect(serverFieldErrors(pbError(500, { title: code('min2') }))).toBeNull();
		expect(serverFieldErrors(pbError(0))).toBeNull();
		expect(serverFieldErrors(new Error('x'))).toBeNull();
	});
});

describe('isAlreadySaved', () => {
	it('recognises the id-taken conflict only', () => {
		expect(isAlreadySaved(pbError(409, { id: code('taken') }))).toBe(true);
		expect(isAlreadySaved(pbError(409, { externalId: code('duplicate') }))).toBe(false);
		expect(isAlreadySaved(pbError(400, { id: code('taken') }))).toBe(false);
		expect(isAlreadySaved(new Error('x'))).toBe(false);
	});
});
