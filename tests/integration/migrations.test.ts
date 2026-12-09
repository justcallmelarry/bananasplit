/// <reference types="node" />
import { execFile, spawn } from 'node:child_process';
import { copyFile, cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, inject, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = promisify(execFile);

/** `migrate down` asks for confirmation on stdin. */
function runConfirmed(bin: string, args: string[]): Promise<void> {
	return new Promise((resolve, reject) => {
		const proc = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
		let output = '';
		proc.stdout.on('data', (d) => (output += d));
		proc.stderr.on('data', (d) => (output += d));
		proc.stdin.end('y\n');
		proc.on('error', reject);
		proc.on('exit', (code) =>
			code === 0 ? resolve() : reject(Object.assign(new Error(output), { stdout: output }))
		);
	});
}

it('applies every migration on a fresh DB, rolls all back, and re-applies', async () => {
	const bin = inject('pocketbaseBin');
	const dir = await mkdtemp(join(tmpdir(), 'bananasplit-migrate-'));
	const flags = [
		`--dir=${dir}`,
		`--migrationsDir=${join(root, 'migrations')}`,
		`--hooksDir=${join(root, 'hooks')}`
	];
	const count = (await readdir(join(root, 'migrations'))).filter((f) => f.endsWith('.js')).length;
	try {
		await run(bin, ['migrate', 'up', ...flags]);
		await runConfirmed(bin, ['migrate', 'down', String(count), ...flags]);
		await run(bin, ['migrate', 'up', ...flags]);
	} catch (err) {
		const e = err as { stdout?: string; stderr?: string };
		expect.fail(`migrate failed:\n${e.stdout ?? ''}${e.stderr ?? ''}`);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

it('re-running the category seed on an existing DB does not duplicate categories', async () => {
	const bin = inject('pocketbaseBin');
	const dir = await mkdtemp(join(tmpdir(), 'bananasplit-reseed-'));
	const migrations = join(dir, 'migrations');
	await cp(join(root, 'migrations'), migrations, { recursive: true });
	await copyFile(
		join(migrations, '1796826001_categories_seed.js'),
		join(migrations, '9999999999_categories_reseed.js')
	);
	try {
		await run(bin, [
			'migrate',
			'up',
			`--dir=${join(dir, 'data')}`,
			`--migrationsDir=${migrations}`
		]);
		const db = new DatabaseSync(join(dir, 'data', 'data.db'), { readOnly: true });
		const row = db
			.prepare('SELECT COUNT(*) AS total, COUNT(DISTINCT key) AS keys FROM categories')
			.get() as { total: number; keys: number };
		db.close();
		expect(row).toEqual({ total: 44, keys: 44 });
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
