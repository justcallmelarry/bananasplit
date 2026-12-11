// Drives the built SPA (npm run build first) in a real Chromium against a throwaway PocketBase:
// the forgot-password and reset-password pages end to end (bananasplit#16).
// Usage: node scripts/password-reset-browser-check.mjs   (CHROME_PATH overrides the browser binary)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const SUPERUSER = ['root@reset.test', 'root-password-123'];
const USER = { email: 'lena@reset.test', password: 'lena-password-123', name: 'Lena' };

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
const dir = await mkdtemp(join(tmpdir(), 'bananasplit-reset-'));
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const common = [
	`--dir=${dir}`,
	`--hooksDir=${join(root, 'hooks')}`,
	`--migrationsDir=${join(root, 'migrations')}`,
	'--automigrate=false'
];
execFileSync(bin, ['superuser', 'upsert', ...SUPERUSER, ...common], { stdio: 'ignore' });
const mails = [];
const smtp = createServer((socket) => {
	let buffer = '';
	let inData = false;
	const reply = (line) => socket.write(`${line}\r\n`);
	socket.on('error', () => {});
	reply('220 sink ESMTP');
	socket.on('data', (chunk) => {
		buffer += chunk.toString('latin1');
		for (;;) {
			if (inData) {
				const end = buffer.indexOf('\r\n.\r\n');
				if (end === -1) return;
				mails.push(buffer.slice(0, end));
				buffer = buffer.slice(end + 5);
				inData = false;
				reply('250 OK');
				continue;
			}
			const nl = buffer.indexOf('\r\n');
			if (nl === -1) return;
			const line = buffer.slice(0, nl);
			buffer = buffer.slice(nl + 2);
			const cmd = line.slice(0, 4).toUpperCase();
			if (cmd === 'EHLO') {
				reply('250-sink');
				reply('250 8BITMIME');
			} else if (cmd === 'DATA') {
				inData = true;
				reply('354 go on');
			} else if (cmd === 'QUIT') {
				reply('221 Bye');
				socket.end();
			} else reply('250 OK');
		}
	});
});
await new Promise((resolve) => smtp.listen(0, '127.0.0.1', resolve));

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
		env: {
			...process.env,
			APP_URL: base,
			SMTP_HOST: '127.0.0.1',
			SMTP_PORT: String(smtp.address().port),
			MAIL_SENDER_ADDRESS: 'noreply@reset.test'
		}
	}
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
let page;
const NEW_PASSWORD = 'lena-new-password-456';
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
	const oldSession = await json('/api/collections/users/auth-with-password', {
		identity: USER.email,
		password: USER.password
	});

	browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH || undefined,
		headless: true
	});
	const context = await browser.newContext();
	page = await context.newPage();
	const problems = [];
	page.on('console', (m) => {
		if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text());
	});
	page.on('pageerror', (e) => problems.push(String(e)));

	const until = async (fn, ms = 8000) => {
		const end = Date.now() + ms;
		while (Date.now() < end) {
			if (await fn()) return true;
			await new Promise((r) => setTimeout(r, 100));
		}
		return false;
	};
	const decode = (raw) =>
		/quoted-printable/i.test(raw)
			? raw
					.replace(/=\r?\n/g, '')
					.replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
			: raw;
	const resetLinks = () =>
		mails
			.map((raw) => /confirm-password-reset\/([A-Za-z0-9._-]+)/.exec(decode(raw))?.[1])
			.filter(Boolean);

	// From the sign-in page the typed address carries over.
	await page.goto(`${base}/sign-in`);
	await page.locator('#email').fill(USER.email);
	await page.getByRole('link', { name: 'Forgot your password?' }).click();
	await page.waitForURL('**/forgot-password**');
	check('the address is carried over', (await page.locator('#email').inputValue()) === USER.email);

	await page.locator('#email').fill('nope');
	await page.getByRole('button', { name: 'Send reset link' }).click();
	check(
		'an invalid address is refused before sending',
		(await page.getByText('Enter a valid email address').count()) === 1
	);

	// A known and an unknown address get the same answer.
	await page.locator('#email').fill('nobody@reset.test');
	await page.getByRole('button', { name: 'Send reset link' }).click();
	const unknown = await page.getByTestId('reset-sent').innerText();
	await page.getByRole('button', { name: 'Use a different email' }).click();
	await page.locator('#email').fill(USER.email);
	await page.getByRole('button', { name: /^(Send reset link|Send again)/ }).click();
	const known = await page.getByTestId('reset-sent').innerText();
	check(
		'known and unknown addresses get the same message',
		unknown.replace('nobody@reset.test', 'X') === known.replace(USER.email, 'X')
	);
	check('only the known address got a mail', await until(() => resetLinks().length === 1));
	check(
		'the resend button counts down',
		(await page.getByRole('button', { name: /Send again in \d+s/ }).count()) === 1
	);

	const [token] = resetLinks();
	await page.goto(`${base}/confirm-password-reset/${token}`);
	await page.locator('#password').fill('short');
	await page.locator('#password-confirm').fill('short');
	await page.getByRole('button', { name: 'Change password' }).click();
	check('a short password is refused', (await page.getByText('Use at least 8').count()) === 1);
	await page.locator('#password').fill(NEW_PASSWORD);
	await page.locator('#password-confirm').fill(`${NEW_PASSWORD}x`);
	await page.getByRole('button', { name: 'Change password' }).click();
	check('a mismatch is refused', (await page.getByText("The passwords don't match").count()) === 1);

	await page.locator('#password-confirm').fill(NEW_PASSWORD);
	await page.getByRole('button', { name: 'Change password' }).click();
	await page.waitForURL('**/sign-in');
	await page.getByText('Password changed. Sign in with your new password.').waitFor();
	check('success goes to sign-in with a toast', true);

	await page.locator('#email').fill(USER.email);
	await page.locator('#password').fill(USER.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.getByText('Invalid email or password.').waitFor();
	check('the old password is rejected', true);
	await page.locator('#password').fill(NEW_PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL('**/groups');
	check('the new password signs in', true);

	// The link works once.
	await page.evaluate(() => localStorage.clear());
	await page.goto(`${base}/confirm-password-reset/${token}`);
	await page.locator('#password').fill('another-password-789');
	await page.locator('#password-confirm').fill('another-password-789');
	await page.getByRole('button', { name: 'Change password' }).click();
	await page.getByText('This link has expired').waitFor();
	check(
		'a used link says so and offers a new one',
		(await page.getByRole('link', { name: 'Send a new link' }).getAttribute('href')) ===
			'/forgot-password'
	);

	// A session from before the reset is no longer accepted.
	const other = await browser.newContext();
	await other.addInitScript(
		([t, r]) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token: t, record: r })),
		[oldSession.token, oldSession.record]
	);
	const op = await other.newPage();
	await op.goto(`${base}/groups`);
	await op.getByRole('dialog').getByText('Sign in again').waitFor();
	check('an old session has to sign in again', true);
	await other.close();

	check('no console errors', problems.length === 0, problems.join(' | '));
} catch (err) {
	console.error(await page?.evaluate(() => document.body.innerText).catch(() => ''));
	throw err;
} finally {
	await browser?.close();
	server.kill();
	smtp.close();
	await rm(dir, { recursive: true, force: true });
}

if (results.includes(false)) process.exit(1);
