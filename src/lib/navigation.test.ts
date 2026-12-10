import { describe, expect, it } from 'vitest';
import {
	rememberNext,
	safeNext,
	signInUrl,
	takeNext,
	urlWith,
	verifyEmailUrl
} from './navigation.js';

describe('safeNext', () => {
	it('keeps same-origin paths', () => {
		expect(safeNext('/invite/abc?x=1')).toBe('/invite/abc?x=1');
	});

	it('keeps paths that only look unusual', () => {
		expect(safeNext('/./groups')).toBe('/./groups');
		expect(safeNext('/groups#//evil.test')).toBe('/groups#//evil.test');
		expect(safeNext('/a?next=https://evil.test')).toBe('/a?next=https://evil.test');
	});

	it.each([
		null,
		undefined,
		'',
		'groups',
		'https://evil.test',
		'http:evil.test',
		'javascript:alert(1)',
		'//evil.test',
		'/\\evil.test',
		'/\t/evil.test',
		'/\n/evil.test',
		'/\r\n/evil.test',
		' //evil.test',
		'\\\\evil.test'
	])('falls back for %j', (next) => {
		expect(safeNext(next)).toBe('/groups');
	});

	it('uses the given fallback', () => {
		expect(safeNext('//evil.test', '')).toBe('');
	});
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

describe('urlWith and verifyEmailUrl', () => {
	it('leaves out empty parameters', () => {
		expect(urlWith('/verify-email', { email: '', next: null })).toBe('/verify-email');
		expect(verifyEmailUrl('a+b@example.com')).toBe('/verify-email?email=a%2Bb%40example.com');
	});

	it('keeps next readable and round-trips', () => {
		const url = verifyEmailUrl('a@example.com', '/invite/x?y=1');
		expect(url).toBe('/verify-email?email=a%40example.com&next=/invite/x%3Fy%3D1');
		const parsed = new URL(url, 'http://x');
		expect(parsed.searchParams.get('email')).toBe('a@example.com');
		expect(parsed.searchParams.get('next')).toBe('/invite/x?y=1');
	});
});

describe('rememberNext and takeNext', () => {
	class MemoryStorage {
		data = new Map<string, string>();
		getItem = (key: string) => this.data.get(key) ?? null;
		setItem = (key: string, value: string) => void this.data.set(key, value);
		removeItem = (key: string) => void this.data.delete(key);
	}
	const storage = () => new MemoryStorage() as unknown as Storage;

	it('returns the remembered path once', () => {
		const s = storage();
		rememberNext('/invite/abc', s);
		expect(takeNext(s)).toBe('/invite/abc');
		expect(takeNext(s)).toBeNull();
	});

	it('ignores unsafe or empty values', () => {
		const s = storage();
		rememberNext('https://evil.test', s);
		rememberNext(null, s);
		expect(takeNext(s)).toBeNull();
	});
});
