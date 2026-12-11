/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));

/** Where the browser's language may be read: the one place that decides the regional format. */
const ALLOWED: Record<string, string> = {
	'lib/format-prefs.svelte.ts': 'turns the browser languages into the Auto regional format',
	'lib/i18n/index.svelte.ts': 'picks the interface language, which is separate from the format'
};

const RULES: [RegExp, string][] = [
	[/navigator\.languages?\b/, 'reads the browser language'],
	[/\bdayjs\.locale\(/, 'sets a global dayjs locale']
];

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return name === 'ui' ? [] : files(path);
		return /\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
	});
}

it('takes the regional format only from formatPrefs (bananasplit#63)', () => {
	const violations: string[] = [];
	for (const file of files(src)) {
		const rel = relative(src, file);
		if (rel in ALLOWED) continue;
		const text = readFileSync(file, 'utf8');
		for (const [pattern, what] of RULES) {
			if (pattern.test(text)) violations.push(`${rel}: ${what}`);
		}
	}
	expect(violations).toEqual([]);
});
