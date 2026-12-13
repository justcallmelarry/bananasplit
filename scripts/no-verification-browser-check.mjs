// Drives the built SPA (npm run build first) in a real Chromium against a throwaway PocketBase
// started with REQUIRE_EMAIL_VERIFICATION=false and no SMTP at all (bananasplit#115): registering
// lands straight in the app, and the page that waits for a verification link is never shown.
// Usage: node scripts/no-verification-browser-check.mjs   (CHROME_PATH overrides the browser binary)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const PASSWORD = 'nina-password-123';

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
const dir = await mkdtemp(join(tmpdir(), 'bananasplit-noverify-'));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const common = [
	`--dir=${dir}`,
	`--hooksDir=${join(root, 'hooks')}`,
	`--migrationsDir=${join(root, 'migrations')}`,
	'--automigrate=false'
];
execFileSync(bin, ['superuser', 'upsert', 'root@noverify.test', 'root-password-123', ...common], {
	stdio: 'ignore'
});
const server = spawn(
	bin,
	[
		'serve',
		`--http=127.0.0.1:${port}`,
		`--publicDir=${join(root, 'build')}`,
		'--hooksWatch=false',
		...common
	],
	{
		stdio: 'ignore',
		env: { ...process.env, APP_URL: base, REQUIRE_EMAIL_VERIFICATION: 'false', SMTP_HOST: '' }
	}
);

let browser;
let page;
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
	const config = await (await fetch(`${base}/api/bananasplit/config`)).json();
	check('the config says verification is off', config.requireEmailVerification === false);

	browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH || undefined,
		headless: true
	});
	page = await (await browser.newContext()).newPage();
	const problems = [];
	page.on('console', (m) => {
		if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text());
	});
	page.on('pageerror', (e) => problems.push(String(e)));
	const seen = [];
	page.on('framenavigated', (frame) => {
		if (frame === page.mainFrame()) seen.push(new URL(frame.url()).pathname);
	});

	const register = async (email, name) => {
		await page.locator('#name').fill(name);
		await page.locator('#email').fill(email);
		await page.locator('#password').fill(PASSWORD);
		await page.locator('#password-confirm').fill(PASSWORD);
		await page.getByRole('button', { name: 'Create account' }).click();
	};

	await page.goto(`${base}/register`);
	await register('nina@noverify.test', 'Nina');
	await page.waitForURL('**/groups');
	check('registering lands in the app', true);
	check('without passing the verification page', !seen.includes('/verify-email'), seen.join(' > '));
	check(
		'the signed-in app is there',
		(await page.getByRole('button', { name: 'User menu' }).count()) === 1
	);
	const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pocketbase_auth')));
	check('the stored account is verified', stored.record.verified === true);

	// A link that asked for somewhere to go keeps its destination.
	await page.evaluate(() => localStorage.clear());
	await page.goto(`${base}/register?next=/groups/new`);
	await register('otto@noverify.test', 'Otto');
	await page.waitForURL('**/groups/new');
	check('a next path is followed straight away', true);
	await page
		.waitForFunction(() => localStorage.getItem('bananasplit:pending-next') === null, null, {
			timeout: 3000
		})
		.catch(() => {});
	const waiting = await page.evaluate(() => localStorage.getItem('bananasplit:pending-next'));
	check('and nothing is left waiting for a verification', waiting === null, String(waiting));

	check('no console errors', problems.length === 0, problems.join(' | '));
} catch (err) {
	console.error(await page?.evaluate(() => document.body.innerText).catch(() => ''));
	throw err;
} finally {
	await browser?.close();
	server.kill();
	await rm(dir, { recursive: true, force: true });
}

if (results.includes(false)) process.exit(1);
