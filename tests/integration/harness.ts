/// <reference types="node" />
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import PocketBase, { type RecordModel } from 'pocketbase';
import { inject } from 'vitest';
import { MailCatcher, type CapturedMail } from './smtp.js';

const root = fileURLToPath(new URL('../..', import.meta.url));

export const SUPERUSER_EMAIL = 'superuser@test.local';
export const SUPERUSER_PASSWORD = 'superuser-password-123';
export const USER_PASSWORD = 'user-password-123';
export const APP_URL = 'http://app.test';

type Instance = {
	url: string;
	proc: ChildProcess;
	dir: string;
	output: string[];
	mail: MailCatcher;
};

let instance: Instance | undefined;
let userCounter = 0;

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = createServer();
		srv.unref();
		srv.on('error', reject);
		srv.listen(0, '127.0.0.1', () => {
			const { port } = srv.address() as { port: number };
			srv.close(() => resolve(port));
		});
	});
}

class PortTaken extends Error {}

/**
 * Waits for this process to log that it is serving, then for /api/health. Matching our own log
 * line matters: if the port was taken, a health check could be answered by another test file's
 * PocketBase on that port.
 */
async function waitForHealth(inst: Instance, timeoutMs = 20_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const log = inst.output.join('');
		if (inst.proc.exitCode !== null) {
			if (log.includes('address already in use')) throw new PortTaken();
			break;
		}
		if (log.includes('Server started')) {
			try {
				const res = await fetch(`${inst.url}/api/health`);
				if (res.ok) return;
			} catch {
				// not listening yet
			}
		}
		await new Promise((r) => setTimeout(r, 50));
	}
	throw new Error(`PocketBase did not become healthy:\n${inst.output.join('')}`);
}

/**
 * Starts a PocketBase with a fresh temp data dir and the repo's hooks and migrations. `env` adds
 * or overrides environment variables for the server (e.g. `AUTH_TOKEN_DAYS`); `serveArgs` adds
 * `serve` flags (e.g. `--publicDir=...`).
 */
export async function startPocketBase(
	env: Record<string, string> = {},
	serveArgs: string[] = [],
	options: { createSuperuser?: boolean; dir?: string } = {}
): Promise<string> {
	if (instance) throw new Error('PocketBase already started for this test file');
	const bin = inject('pocketbaseBin');
	const dir = options.dir ?? (await mkdtemp(join(tmpdir(), 'bananasplit-it-')));
	// Without --automigrate=false, a test that edits a collection through the admin API would
	// write a migration file into the repo's migrations/, and every later run would apply it.
	const common = [
		`--dir=${dir}`,
		`--hooksDir=${join(root, 'hooks')}`,
		`--migrationsDir=${join(root, 'migrations')}`,
		'--automigrate=false'
	];

	// Runs the migrations and creates the superuser before the server holds the DB. A test of the
	// first-run bootstrap leaves it out and lets the server's environment create one.
	if (options.createSuperuser !== false) {
		await promisify(execFile)(bin, [
			'superuser',
			'upsert',
			SUPERUSER_EMAIL,
			SUPERUSER_PASSWORD,
			...common
		]);
	}

	const mail = new MailCatcher();
	const smtpPort = await mail.start();
	// freePort() releases the port before PocketBase binds it, so a test file starting in
	// parallel can take it first; then try another one.
	for (let attempt = 1; ; attempt++) {
		const port = await freePort();
		const proc = spawn(
			bin,
			['serve', `--http=127.0.0.1:${port}`, '--hooksWatch=false', ...common, ...serveArgs],
			{
				stdio: ['ignore', 'pipe', 'pipe'],
				env: {
					...process.env,
					APP_URL,
					SMTP_HOST: '127.0.0.1',
					SMTP_PORT: String(smtpPort),
					MAIL_SENDER_ADDRESS: 'noreply@test.local',
					ENABLE_EXPENSE_DOCUMENTS: 'true',
					...env
				}
			}
		);
		const output: string[] = [];
		const collect = (chunk: Buffer) => {
			output.push(chunk.toString());
			if (process.env.PB_TEST_LOG) process.stderr.write(chunk);
		};
		proc.stdout!.on('data', collect);
		proc.stderr!.on('data', collect);

		const candidate: Instance = { url: `http://127.0.0.1:${port}`, proc, dir, output, mail };
		try {
			await waitForHealth(candidate);
			instance = candidate;
			break;
		} catch (err) {
			if (!(err instanceof PortTaken) || attempt >= 5) {
				if (proc.exitCode === null) proc.kill('SIGTERM');
				await mail.stop();
				await rm(dir, { recursive: true, force: true });
				throw err;
			}
		}
	}
	// With no superuser at all (a test of the first-run state) there is nobody to ask for it.
	if (options.createSuperuser !== false || env.SUPERUSER_EMAIL === SUPERUSER_EMAIL) {
		await setRateLimitBypass(true);
	}
	return instance.url;
}

export async function stopPocketBase(options: { keepDir?: boolean } = {}) {
	if (!instance) return;
	const { proc, dir, mail } = instance;
	instance = undefined;
	await mail.stop();
	if (proc.exitCode === null) {
		const exited = new Promise((r) => proc.once('exit', r));
		proc.kill('SIGTERM');
		await exited;
	}
	if (!options.keepDir) await rm(dir, { recursive: true, force: true });
}

/**
 * Replaces this file's PocketBase with a fresh one (empty DB) started with `env` and `serveArgs`.
 * `createSuperuser: false` starts it without the test superuser; `keepData: true` starts it on the
 * data of the one it replaces, for a test of what a restart with other settings does.
 */
export async function restartPocketBase(
	env: Record<string, string> = {},
	serveArgs: string[] = [],
	options: { createSuperuser?: boolean; keepData?: boolean } = {}
): Promise<string> {
	const dir = options.keepData ? instance?.dir : undefined;
	await stopPocketBase({ keepDir: dir !== undefined });
	return startPocketBase(env, serveArgs, { ...options, dir });
}

/**
 * Runs a statement straight against the running server's SQLite file, for what the API will not
 * let a test do: stamping rows with a chosen `updated` time to make them collide.
 */
export function sql(statement: string, ...params: (string | number)[]): void {
	if (!instance) throw new Error('PocketBase is not running');
	const db = new DatabaseSync(join(instance.dir, 'data.db'));
	try {
		db.exec('PRAGMA busy_timeout = 5000');
		db.prepare(statement).run(...params);
	} finally {
		db.close();
	}
}

export function pbUrl(): string {
	if (!instance)
		throw new Error('PocketBase is not running; is tests/integration/setup.ts loaded?');
	return instance.url;
}

/** An unauthenticated SDK client for the current test file's PocketBase. */
export function client(): PocketBase {
	const pb = new PocketBase(pbUrl());
	pb.autoCancellation(false);
	return pb;
}

export async function adminClient(): Promise<PocketBase> {
	const pb = client();
	await pb.collection('_superusers').authWithPassword(SUPERUSER_EMAIL, SUPERUSER_PASSWORD);
	return pb;
}

export function uniqueEmail(prefix = 'user'): string {
	userCounter += 1;
	return `${prefix}-${userCounter}-${Date.now()}@test.local`;
}

/**
 * Creates a verified user through the superuser API (no mail is sent) and returns an SDK client
 * authenticated as that user.
 */
export async function createUser(
	email = uniqueEmail(),
	fields: Record<string, unknown> = {}
): Promise<{ pb: PocketBase; user: RecordModel; email: string; password: string }> {
	const admin = await adminClient();
	await admin.collection('users').create({
		email,
		password: USER_PASSWORD,
		passwordConfirm: USER_PASSWORD,
		verified: true,
		...fields
	});
	const pb = client();
	const auth = await pb.collection('users').authWithPassword(email, USER_PASSWORD);
	return { pb, user: auth.record, email, password: USER_PASSWORD };
}

/**
 * Tests hit auth endpoints far more often than real users, so the harness excludes 127.0.0.1 from
 * the rate limiter. Rate-limit tests turn the bypass off.
 */
export async function setRateLimitBypass(bypass: boolean) {
	const admin = await adminClient();
	await admin.settings.update({ rateLimits: { excludedIPs: bypass ? ['127.0.0.1'] : [] } });
}

/** Mails PocketBase sent so far in this test file, oldest first. */
export function mails(): CapturedMail[] {
	if (!instance) throw new Error('PocketBase is not running');
	return instance.mail.mails;
}

export async function waitForMail(
	predicate: (mail: CapturedMail) => boolean,
	timeoutMs = 5_000
): Promise<CapturedMail> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		const found = mails().find(predicate);
		if (found) return found;
		await new Promise((r) => setTimeout(r, 25));
	}
	throw new Error(`No matching mail within ${timeoutMs}ms; got ${mails().length} mail(s)`);
}

/** Extracts the token from an SPA link like `{APP_URL}/<path>/<token>` in a captured mail. */
export function tokenFromMail(mail: CapturedMail, path: string): string {
	const match = new RegExp(`${APP_URL}/${path}/([A-Za-z0-9._-]+)`).exec(mail.body);
	if (!match) throw new Error(`No ${path} link in mail:\n${mail.body}`);
	return match[1];
}
