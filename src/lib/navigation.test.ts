import { describe, expect, it } from 'vitest';
import { safeNext, signInUrl } from './navigation.js';

describe('safeNext', () => {
	it('keeps same-origin paths', () => {
		expect(safeNext('/invite/abc?x=1')).toBe('/invite/abc?x=1');
	});

	it.each([null, undefined, '', 'groups', 'https://evil.test', '//evil.test', '/\\evil.test'])(
		'falls back for %s',
		(next) => {
			expect(safeNext(next)).toBe('/groups');
		}
	);
});

describe('signInUrl', () => {
	it('encodes the path into next', () => {
		expect(signInUrl('/groups')).toBe('/sign-in?next=/groups');
		expect(signInUrl('/invite/abc?x=1&y=2')).toBe('/sign-in?next=/invite/abc%3Fx%3D1%26y%3D2');
	});

	it('round-trips through URLSearchParams', () => {
		const next = '/groups/a b?tab=balances';
		const url = new URL(signInUrl(next), 'http://x');
		expect(url.searchParams.get('next')).toBe(next);
	});
});
