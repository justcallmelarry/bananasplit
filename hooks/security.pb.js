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

	// The pages are the .html files at the top of the public dir: the SPA shell, the offline page
	// and the prerendered landing page, each with its own inline start-up script.
	const scriptHashes = () => {
		const root = publicDirFromArgs($os.args);
		let pages = [];
		try {
			pages = $os
				.readDir(root)
				.map((entry) => entry.name())
				.filter((name) => name.endsWith('.html'))
				.sort();
		} catch (_) {
			// No built app: nothing to allow.
		}
		const version = pages
			.map((name) => `${name}:${$os.stat(`${root}/${name}`).modTime().unixNano()}`)
			.join(',');
		return cachedScriptHashes(version, () => {
			const hashes = [];
			for (const name of pages) {
				for (const hash of inlineScriptHashes(
					toString($os.readFile(`${root}/${name}`)),
					$security.sha256
				)) {
					if (!hashes.includes(hash)) hashes.push(hash);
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
