// Drives the built SPA (npm run build first) in a real Chromium against a throwaway PocketBase:
// the recurring expenses list, its actions and its links (bananasplit#57).
// Usage: node scripts/recurring-browser-check.mjs   (CHROME_PATH overrides the browser binary)
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));
const SUPERUSER = ['root@recurring.test', 'root-password-123'];
const USER = { email: 'lena@recurring.test', password: 'lena-password-123', name: 'Lena' };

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
const dir = await mkdtemp(join(tmpdir(), 'bananasplit-recurring-'));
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
	const created = await json(
		'/api/bananasplit/groups',
		{
			name: 'Flat',
			currency: '€',
			currencyCode: 'EUR',
			participants: [{ name: 'Lena' }, { name: 'Milo' }],
			me: 0
		},
		session.token
	);
	const groupId = created.id;

	browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH || undefined,
		headless: true
	});
	const context = await browser.newContext();
	await context.addInitScript(
		([token, record]) => localStorage.setItem('pocketbase_auth', JSON.stringify({ token, record })),
		[session.token, session.record]
	);
	page = await context.newPage();
	const problems = [];
	page.on('console', (m) => {
		if (m.type() === 'error') problems.push(m.text());
	});
	page.on('pageerror', (e) => problems.push(String(e)));

	const group = `${base}/groups/${groupId}`;
	const status = () => page.getByTestId('series-status').first().getAttribute('data-status');
	// The toast comes before the list is fetched again, so wait for the row itself.
	const statusBecomes = (value) =>
		page.locator(`[data-testid="series-status"][data-status="${value}"]`).first().waitFor();
	const activeCount = async () =>
		(await page.getByTestId('filter-active').locator('span').innerText()).trim();
	const menu = async (name) => {
		await page
			.getByRole('button', { name: /^Actions for / })
			.first()
			.click();
		await page.getByRole('menuitem', { name }).click();
	};

	// Empty states before anything exists.
	await page.goto(`${base}/groups`);
	await page.getByRole('link', { name: /Flat/ }).first().waitFor();
	await page.goto(`${group}/information`);
	await page.getByText('No active recurring expenses').waitFor();
	check('empty: the active filter explains itself', true);
	check('empty: the Active filter counts 0', (await activeCount()) === '0');

	// Create a monthly expense through the Advanced section.
	await page.goto(`${group}/expenses/create`);
	await page.locator('#expense-title').fill('Rent');
	await page.locator('#expense-amount').fill('900');
	await page.getByTestId('advanced-trigger').click();
	await page.getByRole('combobox', { name: 'Repeat' }).click();
	await page.getByRole('option', { name: 'Monthly' }).click();
	const nextInForm = (await page.getByTestId('next-occurrence').innerText()).replace(
		/^Next expense on |\.$/g,
		''
	);
	await page.getByRole('button', { name: 'Add expense' }).first().click();
	await page.waitForURL(`**/groups/${groupId}/expenses`);

	await page.getByRole('link', { name: 'Information' }).click();
	await page.waitForURL('**/information');
	await page.getByTestId('series-list').waitFor();
	check('create: the series is Active', (await status()) === 'active');
	check(
		'create: the next date matches the form',
		(await page.getByTestId('series-next').innerText()).includes(nextInForm),
		`${nextInForm} vs ${await page.getByTestId('series-next').innerText()}`
	);
	check('create: the Active filter counts 1', (await activeCount()) === '1');
	check(
		'create: the summary shows the monthly cost',
		(await page.getByTestId('recurring-summary').innerText()).includes('900')
	);
	check(
		'create: the cadence is in words',
		(await page.getByText(/^Every month on the \d+(st|nd|rd|th)$/).count()) === 1
	);

	// Pause: status flips, the next date goes, the count and summary follow, no reload.
	await menu('Pause');
	await page.getByText('Rent is paused').waitFor();
	await page.getByTestId('filter-paused').click();
	await page.getByTestId('series-list').waitFor();
	await statusBecomes('paused');
	check('pause: the series is Paused', (await status()) === 'paused');
	check('pause: no next date', (await page.getByTestId('series-next').count()) === 0);
	check('pause: the Active filter counts 0', (await activeCount()) === '0');
	check('pause: the summary is gone', (await page.getByTestId('recurring-summary').count()) === 0);

	// Resume: nothing was missed, so no question.
	await menu('Resume');
	await page.getByText('Rent is active again').waitFor();
	await page.getByTestId('filter-active').click();
	await page.getByTestId('series-list').waitFor();
	await statusBecomes('active');
	check(
		'resume: Active again with a next date',
		(await status()) === 'active' && (await page.getByTestId('series-next').count()) === 1
	);

	// Offline: readable, actions disabled with a reason.
	await context.setOffline(true);
	await page.getByTestId('recurring-offline').waitFor();
	await page
		.getByRole('button', { name: /^Actions for / })
		.first()
		.click();
	check(
		'offline: Pause is disabled',
		(await page.getByRole('menuitem', { name: 'Pause' }).getAttribute('aria-disabled')) === 'true'
	);
	check(
		'offline: View expenses is still available',
		(await page.getByRole('menuitem', { name: 'View expenses' }).getAttribute('aria-disabled')) !==
			'true'
	);
	await page.keyboard.press('Escape');
	await context.setOffline(false);
	await page.getByTestId('recurring-offline').waitFor({ state: 'detached' });

	// Occurrences link filters the expense list.
	const participants = await (
		await fetch(
			`${base}/api/collections/participants/records?filter=${encodeURIComponent(`group="${groupId}"`)}`,
			{ headers: { authorization: session.token } }
		)
	).json();
	const coffee = await json(
		`/api/bananasplit/groups/${groupId}/expenses`,
		{
			title: 'Coffee',
			amount: 300,
			expenseDate: '2026-01-01',
			paidBy: participants.items[0].id,
			paidFor: participants.items.map((p) => ({ participant: p.id, shares: 100 })),
			splitMode: 'EVENLY'
		},
		session.token
	);
	check(
		'setup: a plain expense exists next to the series',
		Boolean(coffee.id),
		JSON.stringify(coffee)
	);
	await page.reload();
	await page.getByTestId('series-list').waitFor();
	await menu('View expenses');
	await page.waitForURL(/expenses\?series=/);
	await page.getByTestId('series-filter').waitFor();
	check(
		'occurrences: the list shows only the series',
		(await page.getByRole('link', { name: /Rent/ }).count()) >= 1 &&
			(await page.getByRole('link', { name: /Coffee/ }).count()) === 0
	);
	check(
		'occurrences: the occurrence carries the Recurring chip',
		(await page.getByText('Recurring', { exact: true }).count()) >= 1
	);
	await page.getByRole('link', { name: 'Show all expenses' }).click();
	await page.waitForURL(`**/groups/${groupId}/expenses`);
	check(
		'occurrences: clearing the filter removes the banner',
		(await page.getByTestId('series-filter').count()) === 0
	);

	// The expense's page names the cadence; its edit page explains what editing means and links back.
	await page.getByRole('link', { name: /Rent/ }).first().click();
	await page.getByTestId('expense-view').waitFor();
	check(
		'view: the series note says how often it repeats',
		/Every month/.test(await page.getByTestId('series-note').innerText())
	);
	await page.getByTestId('expense-view-edit').click();
	await page.waitForURL(/\/edit$/);
	await page.getByTestId('series-note').waitFor();
	check(
		'edit: the latest occurrence says it changes future ones',
		(await page.getByTestId('series-note').innerText()).includes('occurrences made from now on')
	);
	await page.getByRole('link', { name: 'Manage the recurring expense' }).click();
	await page.waitForURL(/information\?series=/);
	check('edit: the link opens the series list', (await status()) === 'active');

	// Stop: confirm, Ended, no actions beyond viewing.
	await menu('Stop for good');
	await page.getByRole('alertdialog').getByRole('button', { name: 'Stop for good' }).click();
	await page.getByText('Rent was stopped').waitFor();
	await statusBecomes('ended');
	check('stop: the series is Ended', (await status()) === 'ended');
	check('stop: no next date', (await page.getByTestId('series-next').count()) === 0);
	check('stop: the Active filter counts 0', (await activeCount()) === '0');
	await page
		.getByRole('button', { name: /^Actions for / })
		.first()
		.click();
	check(
		'stop: Pause and Stop are gone from the menu',
		(await page.getByRole('menuitem', { name: /^(Pause|Stop for good|Resume)$/ }).count()) === 0
	);
	await page.keyboard.press('Escape');
	await page.getByTestId('filter-active').click();
	check(
		'stop: the Active filter is empty again',
		(await page.getByText('No active recurring expenses').count()) === 1
	);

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
