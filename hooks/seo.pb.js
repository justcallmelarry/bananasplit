/// <reference path="../pocketbase/pb_data/types.d.ts" />

// The prerendered landing page, robots.txt and sitemap.xml (bananasplit#53). The last two are
// routes rather than static files because a sitemap needs absolute URLs and the site's address is
// only known at run time: `APP_URL`, else the host the request came to.

routerAdd('GET', '/robots.txt', (e) => {
	const { robotsTxt, siteOrigin } = require(`${__hooks}/lib/seo.js`);
	e.response.header().set('Cache-Control', 'public, max-age=3600');
	return e.blob(200, 'text/plain; charset=utf-8', toBytes(robotsTxt(siteOrigin(e))));
});

routerAdd('GET', '/sitemap.xml', (e) => {
	const { sitemapXml, siteOrigin } = require(`${__hooks}/lib/seo.js`);
	e.response.header().set('Cache-Control', 'public, max-age=3600');
	return e.blob(200, 'application/xml; charset=utf-8', toBytes(sitemapXml(siteOrigin(e))));
});

// PocketBase maps a path to a file by its exact name, so `/landing` would get the SPA shell and
// only `/landing.html` the prerendered page. Crawlers and the first paint want the HTML.
routerAdd('GET', '/landing', (e) => {
	const { publicDirFromArgs } = require(`${__hooks}/lib/static-headers.js`);
	const root = publicDirFromArgs($os.args);
	let page;
	try {
		page = $os.readFile(`${root}/landing.html`);
	} catch (_) {
		try {
			// No prerendered page: the shell renders it.
			page = $os.readFile(`${root}/index.html`);
		} catch (_) {
			throw new NotFoundError();
		}
	}
	return e.blob(200, 'text/html; charset=utf-8', page);
});
