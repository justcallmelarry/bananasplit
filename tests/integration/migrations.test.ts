/// <reference types="node" />
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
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
