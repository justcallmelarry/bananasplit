/// <reference path="../../pocketbase/pb_data/types.d.ts" />

/** The pages a crawler may index: only the public landing page. */
const INDEXABLE_PATHS = ['/landing'];

/**
 * What a crawler is asked to leave alone: the API, the admin UI and everything behind a sign-in
 * (the app's pages also say `noindex`). Invite links stay out of search results altogether.
 */
const DISALLOWED_PATHS = ['/api/', '/_/', '/groups', '/account', '/invite/'];

function robotsTxt(origin) {
	return [
		'User-agent: *',
		...INDEXABLE_PATHS.map((path) => `Allow: ${path}`),
		...DISALLOWED_PATHS.map((path) => `Disallow: ${path}`),
		'',
		`Sitemap: ${origin}/sitemap.xml`,
		''
	].join('\n');
}

const escapeXml = (text) =>
	text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function sitemapXml(origin) {
	const urls = INDEXABLE_PATHS.map((path) => `\t<url><loc>${escapeXml(origin + path)}</loc></url>`);
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		...urls,
		'</urlset>',
		''
	].join('\n');
}

/** The site's public address: `APP_URL`, the stored `appURL` setting, else the request's host. */
function siteOrigin(e) {
	const { getEnv } = require(`${__hooks}/lib/env.js`);
	const configured = getEnv('APP_URL') || e.app.settings().meta.appURL;
	return (configured || `http://${e.request.host}`).replace(/\/+$/, '');
}

module.exports = { robotsTxt, siteOrigin, sitemapXml };
