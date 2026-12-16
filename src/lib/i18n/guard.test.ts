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
	// Stripped until nothing changes, so a block that only forms once another is removed goes too.
	let text = source;
	for (let previous = ''; previous !== text;) {
		previous = text;
		text = text
			.replace(/<script[\s\S]*?<\/script[^>]*>/gi, '')
			.replace(/<style[\s\S]*?<\/style[^>]*>/gi, '')
			.replace(/<!--[\s\S]*?-->/g, '');
	}
	for (let depth = 0; depth < 10; depth++) text = text.replace(/\{[^{}]*\}/g, '');
	return text
		.replace(/<[^>]*>/g, '\n')
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
}
