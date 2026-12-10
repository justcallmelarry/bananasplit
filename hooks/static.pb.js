/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Cache headers for the SPA that PocketBase serves from its public dir: PocketBase sets none, and
// the service worker script and the HTML must revalidate for updates to reach installed clients.
routerUse((e) => {
	const method = e.request.method;
	if (method === 'GET' || method === 'HEAD') {
		const { cacheControlFor, contentTypeFor, publicDirFromArgs } = require(
			`${__hooks}/lib/static-headers.js`
		);
		const root = publicDirFromArgs($os.args);
		const isFile = (path) => {
			try {
				return !$os.stat(`${root}${path}`).isDir();
			} catch (_) {
				return false;
			}
		};
		const value = cacheControlFor(e.request.url.path, isFile);
		if (value) e.response.header().set('Cache-Control', value);
		const type = contentTypeFor(e.request.url.path);
		if (type) e.response.header().set('Content-Type', type);
	}
	return e.next();
});
