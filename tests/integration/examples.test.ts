/// <reference types="node" />
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { addGuest, createGroup } from './fixtures.js';
import { adminClient, createUser, pbUrl, USER_PASSWORD } from './harness.js';

/**
 * The scripts in examples/ (bananasplit#65) run against a real server, so what the docs point to
 * keeps working. They need curl and jq (shell), Node (TypeScript and JavaScript) and uv (Python);
 * CI has all of them, and a machine without one skips that example.
 */

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = promisify(execFile);
const has = (command: string) => spawnSync(command, ['--version']).status === 0;
const CI = Boolean(process.env.CI);

async function fixture() {
	const user = await createUser(undefined, { name: 'Anna' });
	const { group } = await createGroup(user, [], { name: 'Trip' });
	await addGuest(group, 'Bob');
	await addGuest(group, 'Cleo');
	return {
		group,
		user,
		env: {
			...process.env,
			BANANASPLIT_URL: pbUrl(),
			BANANASPLIT_EMAIL: user.user.email as string,
			BANANASPLIT_PASSWORD: USER_PASSWORD,
			BANANASPLIT_GROUP: 'Trip'
		}
	};
}

async function expensesOf(groupId: string) {
	const admin = await adminClient();
	return admin
		.collection('expenses')
		.getFullList({ filter: admin.filter('group = {:g}', { g: groupId }), sort: 'created' });
}

type Runner = { name: string; available: boolean; command: string; args: string[] };

const createRunners: Runner[] = [
	{
		name: 'shell',
		available: has('curl') && has('jq'),
		command: 'examples/create-expense.sh',
		args: []
	},
	{
		name: 'Node',
		available: true,
		command: process.execPath,
		args: ['examples/create-expense.mjs']
	},
	{
		name: 'Python',
		available: has('uv'),
		command: 'uv',
		args: ['run', 'examples/create_expense.py']
	}
];

const importRunners: Runner[] = [
	{
		name: 'TypeScript',
		available: true,
		command: process.execPath,
		args: ['examples/import-csv.ts', 'examples/sample-expenses.csv']
	},
	{
		name: 'Python',
		available: has('uv'),
		command: 'uv',
		args: ['run', 'examples/import_csv.py', 'examples/sample-expenses.csv']
	}
];

describe('create one expense, then again', () => {
	for (const runner of createRunners) {
		it.skipIf(!runner.available && !CI)(`${runner.name}: created, then exists`, async () => {
			const { group, env } = await fixture();
			const { stdout } = await run(runner.command, runner.args, { cwd: root, env });
			expect(stdout).toContain('first request: created');
			expect(stdout).toContain('second request: exists');
			const [expense, ...rest] = await expensesOf(group.id);
			expect(rest).toEqual([]);
			expect(expense).toMatchObject({
				title: 'Coffee',
				amount: 380,
				external_source: 'example',
				external_id: 'coffee-2026-09-01'
			});
		});
	}
});

describe('import a CSV, then again', () => {
	for (const runner of importRunners) {
		it.skipIf(!runner.available && !CI)(
			`${runner.name}: four rows once, nothing the second time`,
			async () => {
				const { group, env } = await fixture();
				const first = await run(runner.command, runner.args, { cwd: root, env });
				expect(first.stdout).toContain('created 4, already there 0, failed 0');
				const created = await expensesOf(group.id);
				expect(created.map((e) => e.title).sort()).toEqual([
					'Coffee',
					'Coffee',
					'Groceries',
					'Taxi home'
				]);

				const second = await run(runner.command, runner.args, { cwd: root, env });
				expect(second.stdout).toContain('created 0, already there 4, failed 0');
				expect(await expensesOf(group.id)).toHaveLength(4);
			}
		);
	}

	it('exports what it imported, in the same columns, and limits the dates', async () => {
		const { env } = await fixture();
		await run(process.execPath, ['examples/import-csv.ts', 'examples/sample-expenses.csv'], {
			cwd: root,
			env
		});
		const all = await run(process.execPath, ['examples/export-csv.mjs'], { cwd: root, env });
		expect(all.stdout.trim().split('\n')).toEqual([
			'date,description,amount,payer,split',
			'2026-09-03,Taxi home,12.00,Cleo,Anna;Cleo',
			'2026-09-02,Groceries,45.10,Bob,Anna;Bob;Cleo',
			'2026-09-01,Coffee,3.80,Anna,Anna;Bob;Cleo',
			'2026-09-01,Coffee,3.80,Anna,Anna;Bob;Cleo'
		]);
		const some = await run(
			process.execPath,
			['examples/export-csv.mjs', '2026-09-02', '2026-09-02'],
			{ cwd: root, env }
		);
		expect(some.stdout.trim().split('\n').slice(1)).toEqual([
			'2026-09-02,Groceries,45.10,Bob,Anna;Bob;Cleo'
		]);
	});

	it('reports a row it cannot import and exits non-zero', async () => {
		const { env } = await fixture();
		await expect(
			run(
				process.execPath,
				['examples/import-csv.ts', 'tests/integration/fixtures/bad-expenses.csv'],
				{
					cwd: root,
					env
				}
			)
		).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('row 2: 400') });
	});
});
