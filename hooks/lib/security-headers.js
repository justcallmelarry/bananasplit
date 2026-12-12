// Response headers for the SPA and the API (bananasplit#48). Pure functions; hooks/security.pb.js
// wires them in. The admin UI under /_/ is PocketBase's own app: it gets everything except a CSP.

const HEX = '0123456789abcdef';
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 of a lowercase hex string, which is what a CSP hash source wants of a SHA-256 digest. */
function hexToBase64(hex) {
	const bytes = [];
	for (let i = 0; i + 1 < hex.length; i += 2) {
		bytes.push(HEX.indexOf(hex[i]) * 16 + HEX.indexOf(hex[i + 1]));
	}
	let out = '';
	for (let i = 0; i < bytes.length; i += 3) {
		const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
		const triple = (a << 16) | ((b || 0) << 8) | (c || 0);
		out += BASE64[(triple >> 18) & 63] + BASE64[(triple >> 12) & 63];
		out += b === undefined ? '=' : BASE64[(triple >> 6) & 63];
		out += c === undefined ? '=' : BASE64[triple & 63];
	}
	return out;
}

/**
 * The bodies of the inline `<script>` elements of an HTML page. SvelteKit's static build starts
 * the app from one whose contents change with every build, so the CSP names it by hash instead of
 * allowing all inline scripts. `sha256Hex` is `$security.sha256` in a hook.
 */
function inlineScriptHashes(html, sha256Hex) {
	const hashes = [];
	const pattern = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
	let match;
	while ((match = pattern.exec(html)) !== null) {
		const attributes = match[1] || '';
		if (/\ssrc\s*=/i.test(attributes) || match[2] === '') continue;
		const hash = `'sha256-${hexToBase64(sha256Hex(match[2]))}'`;
		if (!hashes.includes(hash)) hashes.push(hash);
	}
	return hashes;
}

/**
 * The SPA's policy: everything from this origin, images also from blob: and data: (receipt
 * previews), the app's own inline start-up script by hash. Inline styles stay allowed because the
 * UI libraries position popovers with style attributes; scripts are what the policy is for.
 */
function contentSecurityPolicy(scriptHashes) {
	return [
		"default-src 'self'",
		`script-src 'self' ${scriptHashes.join(' ')}`.trim(),
		"style-src 'self' 'unsafe-inline'",
		"img-src 'self' blob: data:",
		"font-src 'self' data:",
		"connect-src 'self'",
		"media-src 'self' blob:",
		"worker-src 'self'",
		"manifest-src 'self'",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'"
	].join('; ');
}

let cachedHashes = { version: null, hashes: [] };

/** `compute()` again only when `version` (the pages' modification time) is not the one before. */
function cachedScriptHashes(version, compute) {
	if (cachedHashes.version !== version) cachedHashes = { version, hashes: compute() };
	return cachedHashes.hashes;
}

/** What a JSON response needs: nothing may load, nothing may frame it. */
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

/** Uploaded files: PocketBase's own policy for them, so a file opened directly cannot run anything. */
const FILE_CSP = "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox";

/** An HTML page rather than an asset: a path without a file extension (the SPA's routes) or .html. */
function isPagePath(path) {
	const last = path.slice(path.lastIndexOf('/') + 1);
	return !last.includes('.') || last.endsWith('.html');
}

const isUnder = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`);

/**
 * The headers to set on a response to `path`. `scriptHashes` is a function so the page is only
 * read for the paths that need it; `hsts` is true when the deployment is served over HTTPS.
 */
function securityHeadersFor(path, { scriptHashes, hsts }) {
	const headers = {
		'X-Content-Type-Options': 'nosniff',
		'Referrer-Policy': 'strict-origin-when-cross-origin',
		'Permissions-Policy':
			'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
		'X-Frame-Options': 'DENY'
	};
	if (hsts) headers['Strict-Transport-Security'] = 'max-age=31536000';
	if (isUnder(path, '/_')) return headers;
	if (isUnder(path, '/api/files')) headers['Content-Security-Policy'] = FILE_CSP;
	else if (isUnder(path, '/api')) headers['Content-Security-Policy'] = API_CSP;
	else if (isPagePath(path))
		headers['Content-Security-Policy'] = contentSecurityPolicy(scriptHashes());
	return headers;
}

/** Largest request body the app's own JSON routes accept; files go through the collection API. */
const MAX_JSON_BODY_BYTES = 1024 * 1024;
/** The Spliit import takes a whole export in one body (bananasplit#45). */
const IMPORT_PATH = '/api/bananasplit/groups/import';
const MAX_IMPORT_BODY_BYTES = 24 * 1024 * 1024;

/**
 * Why a request to a custom route must be refused before its body is read, or null. A body of
 * unknown length (chunked) cannot be checked up front, and no client of ours sends one.
 */
function bodyRefusal(method, path, contentLength) {
	if (!path.startsWith('/api/bananasplit/')) return null;
	if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH') return null;
	if (contentLength < 0) return { status: 411, message: 'A Content-Length header is required.' };
	const limit = path === IMPORT_PATH ? MAX_IMPORT_BODY_BYTES : MAX_JSON_BODY_BYTES;
	if (contentLength > limit) return { status: 413, message: 'The request body is too large.' };
	return null;
}

module.exports = {
	MAX_IMPORT_BODY_BYTES,
	MAX_JSON_BODY_BYTES,
	bodyRefusal,
	cachedScriptHashes,
	contentSecurityPolicy,
	hexToBase64,
	inlineScriptHashes,
	securityHeadersFor
};
