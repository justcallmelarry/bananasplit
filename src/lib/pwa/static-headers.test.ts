/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The hook libs are CommonJS for goja, but the package is `type: module`, so evaluate the file.
const source = readFileSync(
	fileURLToPath(new URL('../../../hooks/lib/static-headers.js', import.meta.url)),
	'utf8'
);
const cjs = { exports: {} as Record<string, unknown> };
new Function('module', source)(cjs);
const { cacheControlFor, contentTypeFor, publicDirFromArgs } = cjs.exports as {
	cacheControlFor: (path: string, isFile: (path: string) => boolean) => string | null;
	contentTypeFor: (path: string) => string | null;
	publicDirFromArgs: (args: string[]) => string;
};

const files = new Set(['/_app/immutable/chunks/a.js']);
const isFile = (path: string) => files.has(path);

describe('cacheControlFor', () => {
	it('is immutable for hashed files that exist', () => {
		expect(cacheControlFor('/_app/immutable/chunks/a.js', isFile)).toBe(
			'public, max-age=31536000, immutable'
		);
	});

	it('revalidates a hashed path that is not a file (it gets the HTML fallback)', () => {
		expect(cacheControlFor('/_app/immutable/chunks/gone.js', isFile)).toBe('no-cache');
	});

	it('revalidates the worker, the manifest, pages and icons', () => {
		for (const path of [
			'/service-worker.js',
			'/manifest.webmanifest',
			'/',
			'/groups/1',
			'/icon-192.png',
			'/_app/version.json'
		]) {
			expect(cacheControlFor(path, isFile), path).toBe('no-cache');
		}
	});

	it('leaves the API and admin UI alone, but not paths that only start like them', () => {
		for (const path of ['/api', '/api/health', '/_', '/_/', '/_/#/settings']) {
			expect(cacheControlFor(path, isFile), path).toBeNull();
		}
		expect(cacheControlFor('/apiary', isFile)).toBe('no-cache');
	});

	it('never trusts a path that climbs out of the immutable directory', () => {
		expect(cacheControlFor('/_app/immutable/../../secret', () => true)).toBe('no-cache');
	});
});

describe('contentTypeFor', () => {
	it('names the manifest, which the platform MIME table does not know', () => {
		expect(contentTypeFor('/manifest.webmanifest')).toBe('application/manifest+json');
		expect(contentTypeFor('/icon-192.png')).toBeNull();
	});
});

describe('publicDirFromArgs', () => {
	it('reads --publicDir=value and --publicDir value', () => {
		expect(publicDirFromArgs(['/pb/pocketbase', 'serve', '--publicDir=/pb/pb_public'])).toBe(
			'/pb/pb_public'
		);
		expect(publicDirFromArgs(['pocketbase', 'serve', '--publicDir', 'build'])).toBe('build');
	});

	it('defaults to pb_public next to the executable', () => {
		expect(publicDirFromArgs(['/opt/pb/pocketbase', 'serve'])).toBe('/opt/pb/pb_public');
		expect(publicDirFromArgs(['pocketbase', 'serve'])).toBe('./pb_public');
	});
});
