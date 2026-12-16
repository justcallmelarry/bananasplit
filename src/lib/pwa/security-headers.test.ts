/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The hook libs are CommonJS for goja, but the package is `type: module`, so evaluate the file.
const source = readFileSync(
	fileURLToPath(new URL('../../../hooks/lib/security-headers.js', import.meta.url)),
	'utf8'
);
const cjs = { exports: {} as Record<string, unknown> };
new Function('module', source)(cjs);
const lib = cjs.exports as {
	MAX_JSON_BODY_BYTES: number;
	MAX_IMPORT_BODY_BYTES: number;
	bodyRefusal: (
		method: string,
		path: string,
		contentLength: number
	) => { status: number; message: string } | null;
	cachedScriptHashes: (version: string, compute: () => string[]) => string[];
	hexToBase64: (hex: string) => string;
	inlineScriptHashes: (html: string, sha256Hex: (text: string) => string) => string[];
	securityHeadersFor: (
		path: string,
		options: { scriptHashes: () => string[]; hsts: boolean }
	) => Record<string, string>;
};

const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex');

describe('hexToBase64', () => {
	it.each(['', 'ff', '00ff', 'cafebabe', '0123456789abcdef'])('matches Node for %j', (hex) => {
		expect(lib.hexToBase64(hex)).toBe(Buffer.from(hex, 'hex').toString('base64'));
	});

	it('encodes a SHA-256 digest the way a CSP expects', () => {
		const digest = createHash('sha256').update('x').digest();
		expect(lib.hexToBase64(digest.toString('hex'))).toBe(digest.toString('base64'));
	});
});

describe('inlineScriptHashes', () => {
	it('hashes inline scripts and skips external and empty ones', () => {
		const html = `<script src="/a.js"></script><script></script>
			<script>{ start(); }</script><script type="module">import "/x.js"</script>`;
		const hashes = lib.inlineScriptHashes(html, sha256Hex);
		const expected = ['{ start(); }', 'import "/x.js"'].map(
			(text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`
		);
		expect(hashes).toEqual(expected);
	});

	it('reads end tags in any case and with spaces before the >', () => {
		const hashes = lib.inlineScriptHashes('<SCRIPT>a</SCRIPT ><script>b</script\n>', sha256Hex);
		expect(hashes).toHaveLength(2);
	});

	it('lists a repeated script once', () => {
		expect(lib.inlineScriptHashes('<script>a</script><script>a</script>', sha256Hex)).toHaveLength(
			1
		);
	});

	it('finds none in a page without inline scripts', () => {
		expect(lib.inlineScriptHashes('<p>hi</p>', sha256Hex)).toEqual([]);
	});
});

describe('securityHeadersFor', () => {
	const options = { scriptHashes: () => ["'sha256-abc='"], hsts: false };
	const headers = (path: string, extra = {}) =>
		lib.securityHeadersFor(path, { ...options, ...extra });

	it('sets the basic headers everywhere', () => {
		for (const path of ['/', '/api/health', '/_/', '/groups/abc', '/_app/immutable/a.js']) {
			expect(headers(path), path).toMatchObject({
				'X-Content-Type-Options': 'nosniff',
				'Referrer-Policy': 'strict-origin-when-cross-origin',
				'X-Frame-Options': 'DENY'
			});
			expect(headers(path)['Permissions-Policy'], path).toContain('camera=(self)');
		}
	});

	it('gives pages the app policy with the start-up script by hash', () => {
		for (const path of ['/', '/groups/abc', '/index.html', '/offline.html']) {
			const csp = headers(path)['Content-Security-Policy'];
			expect(csp, path).toContain("script-src 'self' 'sha256-abc='");
			expect(csp, path).toContain("img-src 'self' blob: data:");
			expect(csp, path).toContain("frame-ancestors 'none'");
			expect(csp, path).not.toContain("script-src 'self' 'unsafe-inline'");
		}
	});

	it('locks down API responses and leaves assets and the admin UI without a policy', () => {
		expect(headers('/api/health')['Content-Security-Policy']).toBe(
			"default-src 'none'; frame-ancestors 'none'"
		);
		expect(headers('/_app/immutable/a.js')['Content-Security-Policy']).toBeUndefined();
		expect(headers('/_/')['Content-Security-Policy']).toBeUndefined();
		expect(headers('/_/something')['Content-Security-Policy']).toBeUndefined();
	});

	it('sandboxes uploaded files', () => {
		expect(headers('/api/files/expense_documents/abc/receipt.png')['Content-Security-Policy']).toBe(
			"default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox"
		);
	});

	it('does not read the pages for anything but a page', () => {
		let reads = 0;
		const counting = { hsts: false, scriptHashes: () => (reads++, []) };
		lib.securityHeadersFor('/api/x', counting);
		lib.securityHeadersFor('/_app/a.js', counting);
		lib.securityHeadersFor('/_/', counting);
		expect(reads).toBe(0);
		lib.securityHeadersFor('/', counting);
		expect(reads).toBe(1);
	});

	it('adds HSTS only when asked to', () => {
		expect(headers('/')['Strict-Transport-Security']).toBeUndefined();
		expect(headers('/', { hsts: true })['Strict-Transport-Security']).toBe('max-age=31536000');
	});
});

describe('cachedScriptHashes', () => {
	it('computes again only when the version changes', () => {
		let runs = 0;
		const compute = () => (runs++, [`h${runs}`]);
		expect(lib.cachedScriptHashes('v-cache-1', compute)).toEqual(['h1']);
		expect(lib.cachedScriptHashes('v-cache-1', compute)).toEqual(['h1']);
		expect(lib.cachedScriptHashes('v-cache-2', compute)).toEqual(['h2']);
		expect(runs).toBe(2);
	});
});

describe('bodyRefusal', () => {
	const limit = () => lib.MAX_JSON_BODY_BYTES;

	it('refuses a body over the limit with 413 and one of unknown length with 411', () => {
		expect(lib.bodyRefusal('POST', '/api/bananasplit/groups', limit() + 1)).toMatchObject({
			status: 413
		});
		expect(lib.bodyRefusal('PUT', '/api/bananasplit/groups/x', -1)).toMatchObject({ status: 411 });
	});

	it('lets a body up to the limit and an empty one through', () => {
		expect(lib.bodyRefusal('POST', '/api/bananasplit/groups', limit())).toBeNull();
		expect(lib.bodyRefusal('POST', '/api/bananasplit/groups/x/leave', 0)).toBeNull();
	});

	it('lets the Spliit import take a whole export, and no more than that', () => {
		const path = '/api/bananasplit/groups/import';
		expect(lib.bodyRefusal('POST', path, lib.MAX_IMPORT_BODY_BYTES)).toBeNull();
		expect(lib.bodyRefusal('POST', path, lib.MAX_IMPORT_BODY_BYTES + 1)).toMatchObject({
			status: 413
		});
		expect(lib.MAX_IMPORT_BODY_BYTES).toBeGreaterThan(limit());
	});

	it('only looks at writes to the app’s own routes', () => {
		expect(lib.bodyRefusal('GET', '/api/bananasplit/config', -1)).toBeNull();
		expect(lib.bodyRefusal('POST', '/api/collections/expense_documents/records', 10_000_000)).toBe(
			null
		);
	});
});
