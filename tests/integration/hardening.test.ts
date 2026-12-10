/// <reference types="node" />
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClientResponseError } from 'pocketbase';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGroup, tinyPng } from './fixtures.js';
import {
	SUPERUSER_EMAIL,
	SUPERUSER_PASSWORD,
	adminClient,
	client,
	createUser,
	pbUrl,
	restartPocketBase,
	setRateLimitBypass,
	startPocketBase,
	stopPocketBase,
	uniqueEmail
} from './harness.js';

const START_SCRIPT = '{ __sveltekit_x = { base: "" }; import("/_app/start.js"); }';
const OFFLINE_SCRIPT = 'document.title = "offline";';
const sha256 = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

let publicDir: string;

beforeAll(async () => {
	publicDir = await mkdtemp(join(tmpdir(), 'bananasplit-hardening-'));
	await mkdir(join(publicDir, '_app'), { recursive: true });
	await writeFile(
		join(publicDir, 'index.html'),
		`<!doctype html><title>shell</title><script src="/_app/a.js"></script><script>${START_SCRIPT}</script>`
	);
	await writeFile(
		join(publicDir, 'offline.html'),
		`<!doctype html><script>${OFFLINE_SCRIPT}</script>`
	);
	await writeFile(join(publicDir, '_app', 'a.js'), 'export {};');
	await restartPocketBase({}, [`--publicDir=${publicDir}`]);
});

afterAll(async () => {
	await rm(publicDir, { recursive: true, force: true });
});

const get = (path: string, init?: RequestInit) => fetch(`${pbUrl()}${path}`, init);

async function status(promise: Promise<unknown>): Promise<number> {
	try {
		await promise;
		return 200;
	} catch (err) {
		if (err instanceof ClientResponseError) return err.status;
		throw err;
	}
}

describe('security headers', () => {
	it.each(['/', '/api/health', '/groups/abc/balances', '/_app/a.js', '/_/'])(
		'sets the basic headers on %s',
		async (path) => {
			const res = await get(path);
			expect(res.headers.get('x-content-type-options')).toBe('nosniff');
			expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
			expect(res.headers.get('x-frame-options')).toBe('DENY');
			expect(res.headers.get('permissions-policy')).toContain('camera=(self)');
		}
	);

	it('gives the app a policy that names its start-up script by hash', async () => {
		for (const path of ['/', '/groups/abc', '/offline.html']) {
			const csp = (await get(path)).headers.get('content-security-policy') ?? '';
			expect(csp, path).toContain("default-src 'self'");
			expect(csp, path).toContain(sha256(START_SCRIPT));
			expect(csp, path).toContain(sha256(OFFLINE_SCRIPT));
			expect(csp, path).toContain("img-src 'self' blob: data:");
			expect(csp, path).toContain("frame-ancestors 'none'");
			expect(csp, path).not.toMatch(/script-src[^;]*unsafe/);
		}
	});

	it('gives API responses a policy that allows nothing', async () => {
		const res = await get('/api/health');
		expect(res.headers.get('content-security-policy')).toBe(
			"default-src 'none'; frame-ancestors 'none'"
		);
	});

	it('leaves the admin UI’s own policy alone', async () => {
		const csp = (await get('/_/')).headers.get('content-security-policy') ?? '';
		expect(csp).not.toContain(sha256(START_SCRIPT));
		expect(csp).not.toContain("img-src 'self' blob: data:");
	});

	it('does not set HSTS by default, and does with FORCE_HSTS', async () => {
		expect((await get('/')).headers.get('strict-transport-security')).toBeNull();
		await restartPocketBase({ FORCE_HSTS: 'true' }, [`--publicDir=${publicDir}`]);
		for (const path of ['/', '/api/health']) {
			expect((await get(path)).headers.get('strict-transport-security')).toBe('max-age=31536000');
		}
		await restartPocketBase({}, [`--publicDir=${publicDir}`]);
	});
});

describe('request body limit', () => {
	it('refuses a JSON body over 1 MiB on the app’s own routes', async () => {
		const me = await createUser();
		const body = JSON.stringify({ name: 'x'.repeat(2 * 1024 * 1024) });
		const res = await get('/api/bananasplit/groups', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: me.pb.authStore.token },
			body
		});
		expect(res.status).toBe(413);
		expect(await res.json()).toMatchObject({ status: 413 });
	});

	it('refuses a body of unknown length', async () => {
		const me = await createUser();
		const res = await get('/api/bananasplit/groups', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Authorization: me.pb.authStore.token },
			body: new ReadableStream({
				start(controller) {
					controller.enqueue(new TextEncoder().encode('{}'));
					controller.close();
				}
			}),
			// @ts-expect-error Node's fetch needs this for a streamed body
			duplex: 'half'
		});
		expect(res.status).toBe(411);
	});

	it('still accepts ordinary requests, and receipts through the collection API', async () => {
		const me = await createUser(undefined, { name: 'Mia' });
		const { group } = await createGroup(me);
		const form = new FormData();
		form.append('group', group.id);
		form.append('file', tinyPng(), 'receipt.png');
		form.append('width', '1');
		form.append('height', '1');
		expect(await status(me.pb.collection('expense_documents').create(form))).toBe(200);
		await me.pb.send('/api/bananasplit/groups', {
			method: 'POST',
			body: { name: 'Trip', currency: '€', participants: [{ name: 'Mia' }], me: 0 }
		});
	});
});

describe('uploaded files', () => {
	it('are served with a sandboxing policy of their own', async () => {
		const me = await createUser(undefined, { name: 'Fay' });
		const { group } = await createGroup(me);
		const form = new FormData();
		form.append('group', group.id);
		form.append('file', tinyPng(), 'receipt.png');
		form.append('width', '1');
		form.append('height', '1');
		const doc = await me.pb.collection('expense_documents').create(form);
		const token = await me.pb.files.getToken();
		const res = await get(`/api/files/expense_documents/${doc.id}/${doc.file}?token=${token}`);
		expect(res.status).toBe(200);
		expect(res.headers.get('content-security-policy')).toContain('sandbox');
		expect(res.headers.get('x-content-type-options')).toBe('nosniff');
	});
});

describe('rate limits', () => {
	it('limits password reset requests per IP', async () => {
		const email = uniqueEmail();
		await createUser(email);
		await setRateLimitBypass(false);
		try {
			const statuses: number[] = [];
			for (let i = 0; i < 6; i++) {
				statuses.push(await status(client().collection('users').requestPasswordReset(email)));
			}
			expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true);
			expect(statuses[5]).toBe(429);
		} finally {
			await setRateLimitBypass(true);
		}
	});

	it('limits verification requests', async () => {
		await setRateLimitBypass(false);
		try {
			const verification: number[] = [];
			for (let i = 0; i < 6; i++) {
				verification.push(
					await status(client().collection('users').requestVerification(uniqueEmail()))
				);
			}
			expect(verification[5]).toBe(429);
		} finally {
			await setRateLimitBypass(true);
		}
	});

	it('puts the upload rule before the generic create rule', async () => {
		const admin = await adminClient();
		const labels = (await admin.settings.getAll()).rateLimits.rules.map(
			(r: { label: string }) => r.label
		);
		expect(labels.indexOf('expense_documents:create')).toBeGreaterThanOrEqual(0);
		expect(labels.indexOf('expense_documents:create')).toBeLessThan(labels.indexOf('*:create'));
		expect(labels.indexOf('users:create')).toBeLessThan(labels.indexOf('*:create'));
	});

	it('applies the upload rule to document uploads', async () => {
		const me = await createUser(undefined, { name: 'Uma' });
		const { group } = await createGroup(me);
		const admin = await adminClient();
		const settings = await admin.settings.getAll();
		const rules = settings.rateLimits.rules.map((r: { label: string; maxRequests: number }) =>
			r.label === 'expense_documents:create' ? { ...r, maxRequests: 2 } : r
		);
		await admin.settings.update({ rateLimits: { rules, excludedIPs: [] } });
		try {
			const upload = () => {
				const form = new FormData();
				form.append('group', group.id);
				form.append('file', tinyPng(), 'receipt.png');
				form.append('width', '1');
				form.append('height', '1');
				return me.pb.collection('expense_documents').create(form);
			};
			expect(await status(upload())).toBe(200);
			expect(await status(upload())).toBe(200);
			expect(await status(upload())).toBe(429);
		} finally {
			await setRateLimitBypass(true);
			await admin.settings.update({ rateLimits: { rules: settings.rateLimits.rules } });
		}
	});
});

describe('trusted proxy headers', () => {
	const reset = (email: string, forwardedFor: string) =>
		client()
			.collection('users')
			.requestPasswordReset(email, { headers: { 'X-Forwarded-For': forwardedFor } });

	async function sixRequests(email: string, address: (i: number) => string) {
		await setRateLimitBypass(false);
		try {
			const statuses: number[] = [];
			for (let i = 0; i < 6; i++) statuses.push(await status(reset(email, address(i))));
			return statuses;
		} finally {
			await setRateLimitBypass(true);
		}
	}

	it('ignores X-Forwarded-For unless a proxy header is trusted', async () => {
		const email = uniqueEmail();
		await createUser(email);
		const statuses = await sixRequests(email, (i) => `203.0.113.${i + 1}`);
		expect(statuses[5]).toBe(429);
	});

	it('tells clients apart by the trusted header', async () => {
		await restartPocketBase({ TRUSTED_PROXY_HEADERS: ' X-Real-IP , X-Forwarded-For ' });
		const admin = await adminClient();
		expect((await admin.settings.getAll()).trustedProxy.headers).toEqual([
			'X-Real-IP',
			'X-Forwarded-For'
		]);

		const email = uniqueEmail();
		await createUser(email);
		const spread = await sixRequests(email, (i) => `203.0.113.${i + 1}`);
		expect(spread.every((s) => s === 200)).toBe(true);
		const one = await sixRequests(email, () => '198.51.100.7');
		expect(one[5]).toBe(429);
		await restartPocketBase();
	});
});

describe('settings from the environment', () => {
	it('has deliberate defaults', async () => {
		const settings = await (await adminClient()).settings.getAll();
		expect(settings.logs.maxDays).toBe(7);
		expect(settings.batch.enabled).toBe(false);
		expect(settings.backups.cron).toBe('');
		expect(settings.trustedProxy.headers).toEqual([]);
		expect(settings.meta.hideControls).toBe(false);
	});

	it('applies backups, logs retention and the admin controls', async () => {
		await restartPocketBase({
			BACKUP_CRON: '0 3 * * *',
			BACKUP_MAX_KEEP: '4',
			LOGS_MAX_DAYS: '30',
			HIDE_ADMIN_CONTROLS: 'true',
			BACKUP_S3_BUCKET: 'backups',
			BACKUP_S3_REGION: 'eu-north-1',
			BACKUP_S3_ENDPOINT: 'https://s3.example.test',
			BACKUP_S3_ACCESS_KEY: 'key',
			BACKUP_S3_SECRET: 'secret',
			BACKUP_S3_FORCE_PATH_STYLE: 'true'
		});
		const settings = await (await adminClient()).settings.getAll();
		expect(settings.backups).toMatchObject({ cron: '0 3 * * *', cronMaxKeep: 4 });
		expect(settings.backups.s3).toMatchObject({
			enabled: true,
			bucket: 'backups',
			region: 'eu-north-1',
			endpoint: 'https://s3.example.test',
			accessKey: 'key',
			forcePathStyle: true
		});
		expect(settings.logs.maxDays).toBe(30);
		expect(settings.meta.hideControls).toBe(true);

		const crons = (await (await adminClient()).send('/api/crons', { method: 'GET' })) as {
			id: string;
			expression: string;
		}[];
		expect(crons.find((c) => c.id === '__pbAutoBackup__')).toMatchObject({
			expression: '0 3 * * *'
		});
		await restartPocketBase();
	});

	it('makes a backup that can be listed and downloaded', async () => {
		const admin = await adminClient();
		await admin.backups.create('manual.zip');
		const backups = await admin.backups.getFullList();
		expect(backups.map((b) => b.key)).toContain('manual.zip');
		const token = await admin.files.getToken();
		const res = await get(`/api/backups/manual.zip?token=${token}`);
		expect(res.status).toBe(200);
		expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
	});

	it.each([
		['BACKUP_CRON', 'not a cron'],
		['BACKUP_MAX_KEEP', '0'],
		['LOGS_MAX_DAYS', 'abc']
	])('refuses to start with an invalid %s', async (name, value) => {
		await stopPocketBase();
		await expect(startPocketBase({ [name]: value })).rejects.toThrow();
		await restartPocketBase();
	});
});

describe('first-run superuser', () => {
	it('creates the superuser from the environment when there is none', async () => {
		await restartPocketBase({ SUPERUSER_EMAIL, SUPERUSER_PASSWORD }, [], {
			createSuperuser: false
		});
		const admin = await adminClient();
		expect(await admin.collection('_superusers').getFullList()).toHaveLength(1);
		await restartPocketBase();
	});

	it('never touches an existing superuser', async () => {
		await restartPocketBase({
			SUPERUSER_EMAIL: 'intruder@test.local',
			SUPERUSER_PASSWORD: 'intruder-password-123'
		});
		const admin = await adminClient();
		const all = await admin.collection('_superusers').getFullList();
		expect(all.map((s) => s.email)).toEqual([SUPERUSER_EMAIL]);
		await expect(
			client()
				.collection('_superusers')
				.authWithPassword('intruder@test.local', 'intruder-password-123')
		).rejects.toMatchObject({ status: 400 });
		await restartPocketBase();
	});
});
