/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));

/** Files allowed to turn numbers into text with Intl/toFixed, with the reason. */
const ALLOWED: Record<string, string> = {
	'lib/money.ts': 'the money formatter',
	'lib/money-plain.ts': "formatMoney's patterns for the hooks, checked against it in its test",
	'lib/currency-conversion.ts': "Spliit's rate conversion returns fixed-digit strings",
	'lib/format.ts': 'dates and file sizes, not money'
};

const RULES: [RegExp, string][] = [
	[/\.toFixed\(/, 'toFixed'],
	[/Intl\.NumberFormat/, 'Intl.NumberFormat'],
	[/\.toLocaleString\(/, 'toLocaleString'],
	[/\.symbol\s*\}\s*\{/, 'currency symbol placed before an amount'],
	[/\$\{[^}]*\.symbol\}\s*\$\{/, 'currency symbol concatenated with an amount']
];

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return name === 'ui' ? [] : files(path);
		return /\.(ts|svelte)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
	});
}

it('formats money only through #lib/money.ts', () => {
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
