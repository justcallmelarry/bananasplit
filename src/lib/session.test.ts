import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import {
	classifyRefreshFailure,
	isTokenExpired,
	refreshDue,
	SESSION_REFRESH_MS
} from './session.js';

describe('refreshDue', () => {
	it('is due when the app has not refreshed yet', () => {
		expect(refreshDue(0, Date.now())).toBe(true);
	});

	it('waits 15 minutes after the last refresh', () => {
		const last = 1_000_000_000;
		expect(SESSION_REFRESH_MS).toBe(15 * 60 * 1000);
		expect(refreshDue(last, last + SESSION_REFRESH_MS - 1)).toBe(false);
		expect(refreshDue(last, last + SESSION_REFRESH_MS)).toBe(true);
	});
});

const failure = (status: number) => new ClientResponseError({ status, response: {} });

describe('classifyRefreshFailure', () => {
	it('treats a missing response as the network, not a verdict on the session', () => {
		expect(classifyRefreshFailure(failure(0))).toBe('network');
		expect(classifyRefreshFailure(new TypeError('Failed to fetch'))).toBe('network');
	});

	it('takes a 401 or 403 as the server rejecting the token', () => {
		expect(classifyRefreshFailure(failure(401))).toBe('rejected');
		expect(classifyRefreshFailure(failure(403))).toBe('rejected');
	});

	it('takes a 404 as the account being gone', () => {
		expect(classifyRefreshFailure(failure(404))).toBe('gone');
	});

	it('leaves the session alone on server errors and rate limits', () => {
		for (const status of [400, 429, 500, 502, 503]) {
			expect(classifyRefreshFailure(failure(status))).toBe('server');
		}
	});
});

function jwt(payload: object) {
	const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
	return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('isTokenExpired', () => {
	const now = Date.UTC(2026, 11, 1);

	it('is false until the exp second has passed', () => {
		const exp = now / 1000 + 60;
		expect(isTokenExpired(jwt({ exp }), now)).toBe(false);
		expect(isTokenExpired(jwt({ exp }), exp * 1000)).toBe(true);
	});

	it('is true for a token with no exp or that cannot be read', () => {
		expect(isTokenExpired(jwt({}), now)).toBe(true);
		expect(isTokenExpired('', now)).toBe(true);
		expect(isTokenExpired('garbage', now)).toBe(true);
	});
});
