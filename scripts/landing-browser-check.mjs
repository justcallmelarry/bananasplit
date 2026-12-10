// Drives the built SPA (npm run build first) in a real Chromium against a throwaway PocketBase:
// the index redirect, the landing page for signed-in and signed-out visitors, hydration and
// offline (bananasplit#53).
// Usage: node scripts/landing-browser-check.mjs   (CHROME_PATH overrides the browser binary)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const SUPERUSER = ['root@landing.test', 'root-password-123'];
const USER = { email: 'lena@landing.test', password: 'lena-password-123', name: 'Lena' };
const HERO = 'Share expenses with friends and family';

const results = [];
const check = (name, ok, detail = '') => {
	results.push(ok);
	console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`);
};

const freePort = () =>
	new Promise((resolve, reject) => {
		const server = createServer();
		server.listen(0, '127.0.0.1', () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
		server.on('error', reject);
	});

const bin = execFileSync(join(root, 'scripts/pocketbase-bin.sh'), { encoding: 'utf8' }).trim();
const dir = await mkdtemp(join(tmpdir(), 'bananasplit-landing-'));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const common = [
	`--dir=${dir}`,
	`--hooksDir=${join(root, 'hooks')}`,
	`--migrationsDir=${join(root, 'migrations')}`,
	'--automigrate=false'
];
execFileSync(bin, ['superuser', 'upsert', ...SUPERUSER, ...common], { stdio: 'ignore' });
const server = spawn(
	bin,
	[
		'serve',
		`--http=127.0.0.1:${port}`,
		`--publicDir=${join(root, 'build')}`,
		'--hooksWatch=false',
		...common
	],
	{ stdio: 'ignore', env: { ...process.env, APP_URL: base } }
);

const json = async (path, body, token) => {
	const res = await fetch(`${base}${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...(token ? { authorization: token } : {}) },
		body: JSON.stringify(body)
	});
	return res.json();
};

let browser;
try {
	for (let i = 0; i < 100; i++) {
		if (
			await fetch(`${base}/api/health`).then(
				(r) => r.ok,
				() => false
			)
		)
			break;
		await new Promise((r) => setTimeout(r, 100));
	}
	const admin = await json('/api/collections/_superusers/auth-with-password', {
		identity: SUPERUSER[0],
		password: SUPERUSER[1]
	});
	await json(
		'/api/collections/users/records',
		{ ...USER, passwordConfirm: USER.password, verified: true },
		admin.token
	);
	const session = await json('/api/collections/users/auth-with-password', {
		identity: USER.email,
		password: USER.password
	});

	browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH || undefined,
		headless: true
	});

	/** A fresh page that records console problems and every time the hero text exists in the DOM. */
	async function open(context) {
		const page = await context.newPage();
		const problems = [];
		page.on('console', (m) => {
			if (['error', 'warning'].includes(m.type())) problems.push(m.text());
		});
		page.on('pageerror', (e) => problems.push(String(e)));
		await page.addInitScript((hero) => {
			window.__heroSeen = false;
			const look = () => {
				if (document.body?.innerText.includes(hero)) window.__heroSeen = true;
			};
			new MutationObserver(look).observe(document, { childList: true, subtree: true });
		}, HERO);
		return { page, problems };
	}

	// Signed out: `/` goes to the landing page.
	{
		const context = await browser.newContext();
		const { page, problems } = await open(context);
		await page.goto(`${base}/`);
		await page.waitForURL('**/landing');
		await page.getByRole('heading', { level: 1, name: HERO }).waitFor();
		check('signed out: / ends on /landing', new URL(page.url()).pathname === '/landing');
		check(
			'signed out: the redirect replaces / in the history',
			(await page.evaluate(() => history.length)) <= 2
		);
		check(
			'signed out: the call to action is create account and sign in',
			(await page.getByRole('link', { name: 'Create account' }).count()) > 0 &&
				(await page.getByRole('link', { name: 'Sign in' }).count()) > 0
		);
		check('signed out: no hydration problems', problems.length === 0, problems.join(' | '));

		// Offline once the service worker has the shell: / and /landing still work.
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.reload();
		await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
		await context.setOffline(true);
		await page.goto(`${base}/`);
		await page.waitForURL('**/landing');
		check(
			'offline: / still reaches the landing page',
			await page.getByRole('heading', { level: 1, name: HERO }).isVisible()
		);
		await page.goto(`${base}/landing`);
		check(
			'offline: /landing opens',
			await page.getByRole('heading', { level: 1, name: HERO }).isVisible()
		);
		await context.setOffline(false);
		await context.close();
	}

	// Signed in: `/` goes straight to the groups without ever showing the landing page.
	{
		const context = await browser.newContext();
		await context.addInitScript(
			([token, record]) =>
				localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record })),
			[session.token, session.record]
		);
		const { page, problems } = await open(context);
		await page.goto(`${base}/`);
		await page.waitForURL('**/groups');
		await page.waitForLoadState('networkidle');
		check('signed in: / ends on /groups', new URL(page.url()).pathname === '/groups');
		check(
			'signed in: the landing page was never rendered on the way',
			(await page.evaluate(() => window.__heroSeen)) === false
		);

		// Offline, the stored session still decides.
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
		await page.reload();
		await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
		await context.setOffline(true);
		await page.goto(`${base}/`);
		await page.waitForURL('**/groups');
		check(
			'signed in, offline: / still goes to /groups',
			new URL(page.url()).pathname === '/groups'
		);
		await context.setOffline(false);

		// They can open the landing page on purpose and stay there. (Going offline above logged
		// failed requests that have nothing to do with it.)
		problems.length = 0;
		await page.goto(`${base}/landing`);
		await page.getByRole('heading', { level: 1, name: HERO }).waitFor();
		await page.getByRole('link', { name: 'Open your groups' }).first().waitFor();
		await page.waitForTimeout(1500);
		check('signed in: /landing stays on /landing', new URL(page.url()).pathname === '/landing');
		check(
			'signed in: the call to action is Open your groups',
			(await page.getByRole('link', { name: 'Create account' }).count()) === 0
		);
		check('signed in: no hydration problems', problems.length === 0, problems.join(' | '));

		// The menu in the navbar has an About entry for them.
		await page.goto(`${base}/groups`);
		await page.getByRole('button', { name: 'User menu' }).click();
		await page.getByRole('menuitem', { name: 'About bananasplit' }).click();
		await page.waitForURL('**/landing');
		check('signed in: About in the user menu opens /landing', true);
		await context.close();
	}

	// Crawlers read the prerendered HTML without running scripts.
	{
		const html = await (await fetch(`${base}/landing`)).text();
		check('prerendered: the heading is in the HTML', html.includes(`<h1`) && html.includes(HERO));
		check(
			'prerendered: title and description are in the HTML',
			/<title>[^<]+<\/title>/.test(html) &&
				/<meta name="description" content="[^"]{50,}"/.test(html)
		);
		check('prerendered: indexable', html.includes('content="index, follow"'));
		const signIn = await (await fetch(`${base}/sign-in`)).text();
		check('other pages are not indexed', !signIn.includes('index, follow'));
		const robots = await (await fetch(`${base}/robots.txt`)).text();
		const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
		check('robots.txt points at the sitemap', robots.includes(`Sitemap: ${base}/sitemap.xml`));
		check('sitemap.xml lists /landing', sitemap.includes(`<loc>${base}/landing</loc>`));
	}
} finally {
	await browser?.close();
	server.kill('SIGTERM');
	await new Promise((r) => server.once('exit', r));
	await rm(dir, { recursive: true, force: true });
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `${failed} check(s) failed` : `All ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
