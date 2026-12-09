// Prints the latest stable PocketBase version from the release feed on ganigeorgiev.com (PocketBase
// no longer publishes releases on GitHub). Fails loudly if the feed or its format changes.
// Usage: node scripts/pb-latest.mjs [feed URL or file]
import { readFile } from 'node:fs/promises';

const FEED = 'https://ganigeorgiev.com/meta/pocketbase/pocketbase/releases.atom';
const source = process.argv[2] ?? FEED;

function fail(message) {
	console.error(`pb-latest: ${message} (${source})`);
	process.exit(1);
}

let xml;
try {
	if (/^https?:/.test(source)) {
		const res = await fetch(source, { headers: { accept: 'application/atom+xml' } });
		if (!res.ok) fail(`HTTP ${res.status}`);
		xml = await res.text();
	} else {
		xml = await readFile(source, 'utf8');
	}
} catch (error) {
	fail(`cannot read the feed: ${error.message}`);
}

if (!/<feed[\s>]/.test(xml)) fail('not an Atom feed');
const titles = [...xml.matchAll(/<entry>[\s\S]*?<title>([^<]*)<\/title>/g)].map((m) => m[1].trim());
if (titles.length === 0) fail('no <entry><title> elements; the feed format changed');

const versions = titles
	.map((title) => title.match(/^v(\d+)\.(\d+)\.(\d+) release$/))
	.filter(Boolean)
	.map((m) => m.slice(1, 4).map(Number));
if (versions.length === 0) {
	fail(`no stable "vX.Y.Z release" titles among: ${titles.slice(0, 5).join(', ')}`);
}
versions.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2]);
console.log(versions[0].join('.'));
