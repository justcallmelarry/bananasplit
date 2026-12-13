import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import {
	errorStatus,
	isBadRequest,
	isNetworkError,
	isRateLimited,
	pbFieldCodes,
	scheduledDeletionDate
} from './pb-errors.js';

const pbError = (status: number, data: unknown = {}) =>
	new ClientResponseError({ status, response: { status, message: 'x', data } });

describe('pb-errors', () => {
	it('extracts field codes', () => {
		const err = pbError(400, {
			email: { code: 'validation_not_unique', message: 'Value must be unique.' }
		});
		expect(pbFieldCodes(err)).toEqual({ email: 'validation_not_unique' });
		expect(pbFieldCodes(new Error('x'))).toEqual({});
	});

	it('tells network failures and rate limits apart', () => {
		expect(isNetworkError(pbError(0))).toBe(true);
		expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
		expect(isNetworkError(pbError(400))).toBe(false);
		expect(isRateLimited(pbError(429))).toBe(true);
		expect(isBadRequest(pbError(400))).toBe(true);
		expect(isBadRequest(pbError(401))).toBe(false);
		expect(isBadRequest(new Error('x'))).toBe(false);
		expect(errorStatus(pbError(410))).toBe(410);
		expect(errorStatus(new Error('x'))).toBeNull();
	});

	it('reads the deletion date of an account that cannot sign in', () => {
		const scheduled = pbError(403, {
			account: { code: 'scheduledForDeletion', message: '2027-01-12 11:45:03.350Z.' }
		});
		expect(scheduledDeletionDate(scheduled)).toBe('2027-01-12 11:45:03.350Z');
		expect(scheduledDeletionDate(pbError(403, { account: { code: 'other', message: 'x' } }))).toBe(
			null
		);
		expect(scheduledDeletionDate(pbError(400))).toBeNull();
		expect(scheduledDeletionDate(new Error('x'))).toBeNull();
	});
});
