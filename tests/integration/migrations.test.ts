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

it('numbers existing expenses per group by creation time and copies the numbers onto the log', async () => {
	const bin = inject('pocketbaseBin');
	const dir = await mkdtemp(join(tmpdir(), 'bananasplit-numbers-'));
	const migrations = join(dir, 'migrations');
	const numbering = '1799300000_expense_numbers.js';
	await cp(join(root, 'migrations'), migrations, { recursive: true });
	await rm(join(migrations, numbering));
	const up = () =>
		run(bin, ['migrate', 'up', `--dir=${join(dir, 'data')}`, `--migrationsDir=${migrations}`]);
	try {
		await up();
		const db = new DatabaseSync(join(dir, 'data', 'data.db'));
		db.exec(`
			INSERT INTO groups (id, name, currency, invite_key) VALUES
				('g1', 'One', '€', 'k1'),
				('g2', 'Two', '€', 'k2');
			INSERT INTO expenses (id, "group", expense_date, title, amount, created) VALUES
				('e3', 'g1', '2026-01-01', 'Third', 1, '2026-01-03 00:00:00.000Z'),
				('e1', 'g1', '2026-01-09', 'First', 1, '2026-01-01 00:00:00.000Z'),
				('e2', 'g1', '2026-01-05', 'Second', 1, '2026-01-02 00:00:00.000Z'),
				('f1', 'g2', '2026-01-01', 'Only', 1, '2026-01-02 00:00:00.000Z');
			INSERT INTO activities (id, "group", activity_type, expense) VALUES
				('a1', 'g1', 'UPDATE_EXPENSE', 'e2'),
				('a2', 'g1', 'DELETE_EXPENSE', 'gone'),
				('a3', 'g1', 'UPDATE_GROUP', '');
		`);
		db.close();
		await copyFile(join(root, 'migrations', numbering), join(migrations, numbering));
		await up();

		const after = new DatabaseSync(join(dir, 'data', 'data.db'), { readOnly: true });
		const numbers = after
			.prepare('SELECT id, number FROM expenses ORDER BY id')
			.all()
			.map((row) => ({ ...row }));
		const counters = after
			.prepare('SELECT id, last_expense_number AS n FROM groups ORDER BY id')
			.all()
			.map((row) => ({ ...row }));
		const logged = after
			.prepare('SELECT id, expense_number AS n FROM activities ORDER BY id')
			.all()
			.map((row) => ({ ...row }));
		after.close();
		expect(numbers).toEqual([
			{ id: 'e1', number: 1 },
			{ id: 'e2', number: 2 },
			{ id: 'e3', number: 3 },
			{ id: 'f1', number: 1 }
		]);
		expect(counters).toEqual([
			{ id: 'g1', n: 3 },
			{ id: 'g2', n: 1 }
		]);
		expect(logged).toEqual([
			{ id: 'a1', n: 2 },
			{ id: 'a2', n: 0 },
			{ id: 'a3', n: 0 }
		]);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
