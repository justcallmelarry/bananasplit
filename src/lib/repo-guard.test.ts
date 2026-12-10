/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));

/** The only places that may talk to PocketBase about synced data (ARCHITECTURE.md, Offline-first). */
const ALLOWED_DIRS = ['lib/repo/', 'lib/api/'];

/** `users` is the auth collection, not synced data. */
const ALLOWED_COLLECTIONS = new Set(['users']);

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return files(path);
		return /\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
	});
}

it('reads and writes synced data only through #lib/repo', () => {
	const violations: string[] = [];
	for (const file of files(src)) {
		const rel = relative(src, file).replaceAll('\\', '/');
		if (ALLOWED_DIRS.some((dir) => rel.startsWith(dir))) continue;
		const text = readFileSync(file, 'utf8');

		for (const match of text.matchAll(/\.collection\(\s*([^)]*)\)/g)) {
			const name = /^['"`]([^'"`]+)['"`]$/.exec(match[1].trim())?.[1];
			if (!name || !ALLOWED_COLLECTIONS.has(name)) {
				violations.push(`${rel}: .collection(${match[1].trim()})`);
			}
		}
		if (/\/api\/bananasplit\/groups\/[^'"`\s]*\/expenses/.test(text)) {
			violations.push(`${rel}: calls the expense routes directly`);
		}
	}
	expect(violations).toEqual([]);
});

it('does not let the guard rot: the repo layer itself does use PocketBase', () => {
	const remote = readFileSync(join(src, 'lib/repo/pb-remote.ts'), 'utf8');
	expect(remote).toMatch(/\.collection\(/);
});
