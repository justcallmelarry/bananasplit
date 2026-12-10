/// <reference path="../pocketbase/pb_data/types.d.ts" />

// Security headers on every response and a size limit for the app's own JSON routes
// (bananasplit#48). The policy and the checks live in lib/security-headers.js.
routerUse((e) => {
	const { getEnv, parseBool } = require(`${__hooks}/lib/env.js`);
	const { bodyRefusal, cachedScriptHashes, inlineScriptHashes, securityHeadersFor } = require(
		`${__hooks}/lib/security-headers.js`
	);
	const { publicDirFromArgs } = require(`${__hooks}/lib/static-headers.js`);

	const path = e.request.url.path;
	const refusal = bodyRefusal(e.request.method, path, e.request.contentLength);
	if (refusal)
		return e.json(refusal.status, { status: refusal.status, message: refusal.message, data: {} });

	const scriptHashes = () => {
		const root = publicDirFromArgs($os.args);
		let version = 'none';
		try {
			version = String($os.stat(`${root}/index.html`).modTime().unixNano());
		} catch (_) {
			// No built app: nothing to allow.
		}
		return cachedScriptHashes(version, () => {
			const hashes = [];
			for (const name of ['index.html', 'offline.html']) {
				try {
					const html = toString($os.readFile(`${root}/${name}`));
					for (const hash of inlineScriptHashes(html, $security.sha256)) {
						if (!hashes.includes(hash)) hashes.push(hash);
					}
				} catch (_) {
					// A page that does not exist has no scripts to allow.
				}
			}
			return hashes;
		});
	};

	const headers = securityHeadersFor(path, {
		scriptHashes,
		hsts: parseBool(getEnv('FORCE_HSTS'))
	});
	for (const name in headers) e.response.header().set(name, headers[name]);
	return e.next();
});
