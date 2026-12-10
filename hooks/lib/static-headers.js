/** Hashed build output never changes under its name; everything else must be revalidated. */
const IMMUTABLE_PREFIX = '/_app/immutable/';

/**
 * The Cache-Control value for a GET to the static handler, or null to leave the response alone
 * (API and admin UI). `isFile(path)` tells whether the path is a real file in the public dir: a
 * missing hashed file is answered with the SPA fallback (HTML), which must never be cached as
 * immutable.
 */
function cacheControlFor(path, isFile) {
	if (path === '/api' || path.startsWith('/api/')) return null;
	if (path === '/_' || path.startsWith('/_/')) return null;
	if (path.startsWith(IMMUTABLE_PREFIX) && !path.includes('..') && isFile(path)) {
		return 'public, max-age=31536000, immutable';
	}
	return 'no-cache';
}

/** Go's MIME table does not know `.webmanifest`, so the manifest would be served as text/plain. */
function contentTypeFor(path) {
	return path === '/manifest.webmanifest' ? 'application/manifest+json' : null;
}

/** `--publicDir` from the command line, else PocketBase's default next to the executable. */
function publicDirFromArgs(args) {
	for (let i = 0; i < args.length; i++) {
		if (args[i].startsWith('--publicDir=')) return args[i].slice('--publicDir='.length);
		if (args[i] === '--publicDir' && i + 1 < args.length) return args[i + 1];
	}
	const exe = args[0] || '';
	const slash = exe.lastIndexOf('/');
	return `${slash >= 0 ? exe.slice(0, slash) : '.'}/pb_public`;
}

module.exports = { cacheControlFor, contentTypeFor, publicDirFromArgs };
