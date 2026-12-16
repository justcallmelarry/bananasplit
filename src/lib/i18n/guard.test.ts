/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../', import.meta.url));

function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return files(path);
		return /\.(svelte|ts)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
	});
}

const own = files(SRC).filter((file) => {
	const name = relative(SRC, file);
	return !name.startsWith('routes/dev/') && !name.startsWith('lib/components/ui/');
});

const PHYSICAL = /(?<=^|[\s"'`:{(!])(-?(?:ml|mr|pl|pr|left|right)-[0-9[]|text-(?:left|right)\b)/m;

describe('interface text and layout', () => {
	it('keeps no per-page `t` object of English strings', () => {
		const offenders = own.filter((file) => /\bconst t = \{/.test(readFileSync(file, 'utf8')));
		expect(offenders.map((file) => relative(SRC, file))).toEqual([]);
	});

	it('uses logical Tailwind utilities, so right-to-left languages mirror', () => {
		const offenders = own
			.filter((file) => PHYSICAL.test(readFileSync(file, 'utf8')))
			.map((file) => relative(SRC, file));
		expect(offenders).toEqual([]);
	});

	it('has no plain-English sentence in a template; text goes through m()', () => {
		const violations: string[] = [];
		for (const file of own.filter((f) => f.endsWith('.svelte'))) {
			for (const line of visibleText(readFileSync(file, 'utf8'))) {
				if (/[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(line)) {
					violations.push(`${relative(SRC, file)}: ${line.slice(0, 120)}`);
				}
			}
		}
		expect(violations).toEqual([]);
	});
});

/** What a reader sees between the tags once scripts, comments, `{...}` and the tags are gone. */
function visibleText(source: string): string[] {
	let text = withoutBlocks(source, '<script', '</script');
	text = withoutBlocks(text, '<style', '</style');
	text = withoutBlocks(text, '<!--', '-->');
	for (let depth = 0; depth < 10; depth++) text = text.replace(/\{[^{}]*\}/g, '');
	return text
		.replace(/<[^>]*>/g, '\n')
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
}

/**
 * `source` without every block from `open` to the `>` that ends the next `close`, in any case
 * (`</SCRIPT >` too). A scan rather than a regex replace, which CodeQL reads as an HTML sanitiser.
 */
function withoutBlocks(source: string, open: string, close: string): string {
	const lower = source.toLowerCase();
	let kept = '';
	let at = 0;
	for (let start = lower.indexOf(open); start !== -1; start = lower.indexOf(open, at)) {
		const end = lower.indexOf(close, start + open.length);
		const after = end === -1 ? -1 : lower.indexOf('>', end + close.length - 1);
		if (after === -1) break;
		kept += source.slice(at, start);
		at = after + 1;
	}
	return kept + source.slice(at);
}
