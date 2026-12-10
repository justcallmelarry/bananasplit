/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));

/** Files allowed to hold colour values, with the reason (docs/design.md). */
const ALLOWED: Record<string, string> = {
	'app.css': 'defines the tokens',
	'app.html': 'theme-color meta must be a literal; it matches the background token'
};

const PALETTE =
	'(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\\d{2,3}';
const RULES: [RegExp, string][] = [
	[/#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/, 'hex colour'],
	[/\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/, 'colour function'],
	[
		new RegExp(
			`\\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|shadow|accent|caret|divide|placeholder)-(?:${PALETTE}|white|black)\\b`
		),
		'Tailwind palette colour (use a token)'
	],
	[
		/var\(--color-/,
		'`--color-*` only exists inside `@theme inline`; use the raw token, e.g. `var(--success)`'
	]
];

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return files(path);
		return /\.(ts|svelte|css|html)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
	});
}

it('uses colour tokens only, never raw colours', () => {
	const violations: string[] = [];
	for (const file of files(src)) {
		const rel = relative(src, file);
		if (rel in ALLOWED) continue;
		readFileSync(file, 'utf8')
			.split('\n')
			.forEach((line, i) => {
				for (const [pattern, what] of RULES) {
					if (pattern.test(line)) violations.push(`${rel}:${i + 1}: ${what}: ${line.trim()}`);
				}
			});
	}
	expect(violations).toEqual([]);
});
