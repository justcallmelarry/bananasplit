/// <reference types="node" />
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_URL, pbUrl, restartPocketBase } from './harness.js';

const SHELL_SCRIPT = 'window.shell = 1;';
const LANDING_SCRIPT = 'window.landing = 1;';
const hash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

let withLanding: string;
let withoutLanding: string;

beforeAll(async () => {
	withLanding = await mkdtemp(join(tmpdir(), 'bananasplit-seo-'));
	withoutLanding = await mkdtemp(join(tmpdir(), 'bananasplit-seo-'));
	const shell = `<!doctype html><title>shell</title><script>${SHELL_SCRIPT}</script>`;
	await writeFile(join(withLanding, 'index.html'), shell);
	await writeFile(join(withoutLanding, 'index.html'), shell);
	await writeFile(
		join(withLanding, 'landing.html'),
		`<!doctype html><title>landing</title><h1>Hello</h1><script>${LANDING_SCRIPT}</script>`
	);
	await restartPocketBase({}, [`--publicDir=${withLanding}`]);
});

afterAll(async () => {
	await rm(withLanding, { recursive: true, force: true });
	await rm(withoutLanding, { recursive: true, force: true });
});

const get = (path: string) => fetch(`${pbUrl()}${path}`);

describe('/landing', () => {
	it('serves the prerendered page, not the SPA shell', async () => {
		const res = await get('/landing');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toMatch(/text\/html/);
		expect(res.headers.get('cache-control')).toBe('no-cache');
		const html = await res.text();
		expect(html).toContain('<h1>Hello</h1>');
		expect(html).not.toContain('<title>shell</title>');
	});

	it('lets the page start from its own inline script and the shell from its own', async () => {
		for (const path of ['/landing', '/groups/abc', '/']) {
			const csp = (await get(path)).headers.get('content-security-policy') ?? '';
			expect(csp, path).toContain(hash(LANDING_SCRIPT));
			expect(csp, path).toContain(hash(SHELL_SCRIPT));
		}
	});

	it('falls back to the shell when there is no prerendered page', async () => {
		await restartPocketBase({}, [`--publicDir=${withoutLanding}`]);
		const html = await (await get('/landing')).text();
		expect(html).toContain('<title>shell</title>');
		await restartPocketBase({}, [`--publicDir=${withLanding}`]);
	});

	it('is still the SPA for everything else', async () => {
		expect(await (await get('/groups/abc')).text()).toContain('<title>shell</title>');
	});
});

describe('robots.txt and sitemap.xml', () => {
	it('build absolute addresses from APP_URL', async () => {
		const robots = await get('/robots.txt');
		expect(robots.status).toBe(200);
		expect(robots.headers.get('content-type')).toMatch(/^text\/plain/);
		const text = await robots.text();
		expect(text).toContain(`Sitemap: ${APP_URL}/sitemap.xml`);
		expect(text).toContain('Allow: /landing');
		expect(text).toContain('Disallow: /api/');

		const sitemap = await get('/sitemap.xml');
		expect(sitemap.status).toBe(200);
		expect(sitemap.headers.get('content-type')).toMatch(/^application\/xml/);
		expect(await sitemap.text()).toContain(`<loc>${APP_URL}/landing</loc>`);
	});

	it('ignore a trailing slash in APP_URL', async () => {
		await restartPocketBase({ APP_URL: 'https://split.example/' }, [`--publicDir=${withLanding}`]);
		expect(await (await get('/sitemap.xml')).text()).toContain(
			'<loc>https://split.example/landing</loc>'
		);
		await restartPocketBase({}, [`--publicDir=${withLanding}`]);
	});
});
