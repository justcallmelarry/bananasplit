// Drives the built SPA (npm run build first) in a real Chromium against a throwaway PocketBase:
// regional format and currency display (bananasplit#63).
// Usage: node scripts/format-browser-check.mjs   (CHROME_PATH overrides the browser binary)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const SUPERUSER = ['root@format.test', 'root-password-123'];
const USER = { email: 'lena@format.test', password: 'lena-password-123', name: 'Lena' };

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
const dir = await mkdtemp(join(tmpdir(), 'bananasplit-format-'));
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
let page;
const KEY = 'bananasplit:format-prefs';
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
	const makeUser = async (name) => {
		const user = { email: `${name}@format.test`, password: `${name}-password-123`, name };
		await json(
			'/api/collections/users/records',
			{ ...user, passwordConfirm: user.password, verified: true },
			admin.token
		);
		return json('/api/collections/users/auth-with-password', {
			identity: user.email,
			password: user.password
		});
	};
	const serverPrefs = async (session) => {
		const res = await fetch(`${base}/api/collections/users/records/${session.record.id}`, {
			headers: { authorization: session.token }
		});
		const record = await res.json();
		return [record.format_locale, record.currency_display];
	};
	const until = async (fn, ms = 8000) => {
		const end = Date.now() + ms;
		while (Date.now() < end) {
			if (await fn()) return true;
			await new Promise((r) => setTimeout(r, 100));
		}
		return false;
	};

	const lena = await makeUser('lena');
	const { id: groupId } = await json(
		'/api/bananasplit/groups',
		{
			name: 'Flat',
			currency: '€',
			currencyCode: 'EUR',
			participants: [{ name: 'Lena' }, { name: 'Milo' }],
			me: 0
		},
		lena.token
	);
	const participants = await (
		await fetch(
			`${base}/api/collections/participants/records?filter=${encodeURIComponent(`group="${groupId}"`)}`,
			{ headers: { authorization: lena.token } }
		)
	).json();
	await json(
		`/api/bananasplit/groups/${groupId}/expenses`,
		{
			title: 'Lunch',
			amount: 1230,
			expenseDate: '2026-01-01',
			paidBy: participants.items[0].id,
			paidFor: participants.items.map((p) => ({ participant: p.id, shares: 100 })),
			splitMode: 'EVENLY'
		},
		lena.token
	);

	browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH || undefined,
		headless: true
	});
	const signedIn = (session, stored) => [
		([token, record, prefs]) => {
			localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record }));
			if (prefs && !localStorage.getItem('seeded')) {
				localStorage.setItem('seeded', '1');
				localStorage.setItem('bananasplit:format-prefs', prefs);
			}
		},
		[session.token, session.record, stored ? JSON.stringify(stored) : null]
	];
	const context = await browser.newContext({ locale: 'en-FI' });
	await context.addInitScript(...signedIn(lena));
	page = await context.newPage();
	const problems = [];
	page.on('console', (m) => {
		if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text()))
			problems.push(m.text());
	});
	page.on('pageerror', (e) => problems.push(String(e)));

	const group = `${base}/groups/${groupId}`;
	const lunch = () => page.getByRole('link', { name: /Lunch/ }).first();
	const setFormat = async (option) => {
		await page.getByRole('button', { name: 'User menu' }).click();
		await page.getByRole('menuitem', { name: 'Regional format' }).click();
		await page.locator('#format-menu-locale').click();
		await page.getByRole('option', { name: option }).click();
	};
	const closeFormat = async () => {
		await page.getByRole('button', { name: 'Done' }).click();
		await page.getByRole('dialog').waitFor({ state: 'detached' });
	};

	await page.goto(`${base}/groups`);
	await page.getByRole('link', { name: /Flat/ }).first().waitFor();
	await page.goto(`${group}/expenses`);
	await lunch().waitFor();
	check(
		'Auto in en-FI: amounts are 12,30 € (suffix, comma)',
		/12,30\s€/.test(await lunch().innerText())
	);

	await setFormat(/en-US/);
	check(
		'preview follows the choice',
		(await page.getByTestId('format-preview-money').innerText()) === '€1,234,567.89'
	);
	await closeFormat();
	check('the list updates without a reload: €12.30', /€12\.30/.test(await lunch().innerText()));
	check(
		'the choice reaches the account',
		await until(async () => (await serverPrefs(lena))[0] === 'en-US')
	);

	// Currency display as code, from the account page.
	await page.goto(`${base}/account`);
	await page.getByLabel(/^Code/).click();
	check(
		'the code display shows EUR',
		/EUR/.test(await page.getByTestId('format-preview-money').innerText())
	);
	check(
		'the display reaches the account',
		await until(async () => (await serverPrefs(lena))[1] === 'code')
	);

	// Persists across reloads and devices (a fresh context with the same account).
	await page.reload();
	await page.getByTestId('format-preview-money').waitFor();
	check(
		'it persists across a reload',
		await until(async () => /EUR/.test(await page.getByTestId('format-preview-money').innerText()))
	);
	{
		const other = await browser.newContext({ locale: 'de-DE' });
		await other.addInitScript(...signedIn(lena));
		const p = await other.newPage();
		await p.goto(`${base}/account`);
		await p.getByTestId('format-preview-money').waitFor();
		check(
			'another device picks up the account choice',
			await until(async () =>
				/^EUR\s1,234,567\.89$/.test(await p.getByTestId('format-preview-money').innerText())
			)
		);
		await other.close();
	}

	// Back to Auto and symbols.
	await page.locator('#format-locale').click();
	await page.getByRole('option', { name: /^Auto/ }).click();
	await page.getByLabel(/^Symbol/).click();
	check(
		'Auto returns to the browser region',
		/^1\s234\s567,89\s€$/u.test(await page.getByTestId('format-preview-money').innerText())
	);

	// Typing 12,5 and 12.5 both mean 1250.
	for (const typed of ['12,5', '12.5']) {
		await page.goto(`${group}/expenses/create`);
		await page.locator('#expense-title').fill(`Typed ${typed}`);
		await page.locator('#expense-amount').fill(typed);
		await page.getByRole('button', { name: 'Add expense' }).click();
		await page.waitForURL(`**/groups/${groupId}/expenses`);
	}
	const typed = async () =>
		(
			await (
				await fetch(
					`${base}/api/collections/expenses/records?filter=${encodeURIComponent('title~"Typed"')}`,
					{ headers: { authorization: lena.token } }
				)
			).json()
		).items;
	await until(async () => (await typed()).length === 2);
	const list = { items: await typed() };
	check(
		'12,5 and 12.5 are both 1250 minor units',
		list.items.length === 2 && list.items.every((e) => e.amount === 1250),
		JSON.stringify(list.items.map((e) => e.amount))
	);
	await page.goto(`${group}/expenses/create`);
	check(
		'the amount adornment follows the format (suffix in en-FI)',
		await page.locator('#expense-amount').evaluate((el) => {
			const group = el.closest('[data-slot="input-group"]');
			const addon = group?.querySelector('[data-slot="input-group-addon"]');
			return Boolean(addon && el.compareDocumentPosition(addon) & Node.DOCUMENT_POSITION_FOLLOWING);
		})
	);

	// Offline: the change is kept and reaches the account when the connection is back.
	await page.goto(`${base}/account`);
	await page.getByTestId('format-preview-money').waitFor();
	await context.setOffline(true);
	await page.locator('#format-locale').click();
	await page.getByRole('option', { name: /sv-SE/ }).click();
	await page.getByTestId('format-unsynced').waitFor();
	check('offline: the change shows as waiting', true);
	check('offline: the account still has the old value', (await serverPrefs(lena))[0] === '');
	await context.setOffline(false);
	check(
		'back online: the change reaches the account',
		await until(async () => (await serverPrefs(lena))[0] === 'sv-SE')
	);

	// Signed out choice goes to an account without one; an account with one wins.
	const milo = await makeUser('milo');
	const fresh = await browser.newContext({ locale: 'en-US' });
	await fresh.addInitScript(
		...signedIn(milo, { formatLocale: 'nb-NO', display: 'code', pending: { userId: null } })
	);
	const fp = await fresh.newPage();
	await fp.goto(`${base}/groups`);
	check(
		'signed-out choice is offered to an account with none',
		await until(async () => (await serverPrefs(milo)).join() === 'nb-NO,code')
	);
	await fresh.close();

	const nina = await makeUser('nina');
	await fetch(`${base}/api/collections/users/records/${nina.record.id}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json', authorization: nina.token },
		body: JSON.stringify({ format_locale: 'fi-FI' })
	});
	const ninaFresh = await json('/api/collections/users/auth-with-password', {
		identity: 'nina@format.test',
		password: 'nina-password-123'
	});
	const wins = await browser.newContext({ locale: 'en-US' });
	await wins.addInitScript(
		...signedIn(ninaFresh, { formatLocale: 'nb-NO', display: 'code', pending: { userId: null } })
	);
	const wp = await wins.newPage();
	await wp.goto(`${base}/account`);
	check(
		'the account wins over a signed-out choice',
		await until(async () =>
			/^1\s234\s567,89\s€$/u.test(await wp.getByTestId('format-preview-money').innerText())
		)
	);
	check('and the account keeps its value', (await serverPrefs(ninaFresh))[0] === 'fi-FI');
	await wins.close();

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
