import { describe, expect, it } from 'vitest';
import { isFresh, tokenExpiry } from './file-token.js';

const jwt = (payload: object) =>
	`header.${btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_')}.signature`;

describe('tokenExpiry', () => {
	it('reads exp in milliseconds', () => {
		expect(tokenExpiry(jwt({ exp: 1_800_000_000 }))).toBe(1_800_000_000_000);
	});

	it('is 0 for anything that is not a token with an expiry', () => {
		expect(tokenExpiry('nonsense')).toBe(0);
		expect(tokenExpiry(jwt({}))).toBe(0);
		expect(tokenExpiry('')).toBe(0);
	});
});

describe('isFresh', () => {
	it('asks again shortly before the token runs out', () => {
		expect(isFresh(100_000, 0)).toBe(true);
		expect(isFresh(100_000, 81_000)).toBe(false);
		expect(isFresh(0, 1)).toBe(false);
	});
});
