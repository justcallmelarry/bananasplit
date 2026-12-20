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
	[/(?<!bananasplit)#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/, 'hex colour'],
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

/** Files where a physical side is the point, with the reason (docs/design.md, right to left). */
const PHYSICAL_ALLOWED: Record<string, string> = {
	'lib/components/ui/sheet/sheet-content.svelte': 'the sheet slides in from a named side',
	'lib/components/ui/scroll-area/scroll-area-scrollbar.svelte':
		'the scrollbar track sits on a named side',
	'routes/dev/styleguide/styleguide.svelte': 'developer reference page'
};

const PHYSICAL =
	/(?<![\w-])-?(?:(?:ml|mr|pl|pr|left|right)-(?:\d|\[|px\b|auto\b|full\b)|text-(?:left|right)\b|float-(?:left|right)\b|(?:rounded|border)-[lr](?:-|\b))/;
const CENTRED = /(?:left|top)-1\/2/g;

it('lays out with logical properties, so right-to-left languages mirror', () => {
	const violations: string[] = [];
	for (const file of files(src)) {
		const rel = relative(src, file);
		if (rel in PHYSICAL_ALLOWED || !/\.(ts|svelte)$/.test(rel)) continue;
		readFileSync(file, 'utf8')
			.split('\n')
			.forEach((line, i) => {
				if (PHYSICAL.test(line.replace(CENTRED, ''))) {
					violations.push(`${rel}:${i + 1}: ${line.trim().slice(0, 160)}`);
				}
			});
	}
	expect(violations).toEqual([]);
});

/**
 * Words follow the interface language, values follow the regional format (ARCHITECTURE.md,
 * "Interface language and regional format"). Constructors that produce words may only appear
 * where the language is passed in by the caller.
 */
const WORD_INTL_ALLOWED: Record<string, string> = {
	'lib/format.ts': 'formatAgo takes the interface language from its caller',
	'lib/currency.ts': 'currency names take the interface language from the caller',
	'lib/format-prefs.ts': 'format names take the interface language from the caller'
};

it('produces words with the interface language only', () => {
	const violations: string[] = [];
	for (const file of files(src)) {
		const rel = relative(src, file);
		if (!/\.(ts|svelte)$/.test(rel) || rel.startsWith('routes/dev/')) continue;
		readFileSync(file, 'utf8')
			.split('\n')
			.forEach((line, i) => {
				const at = `${rel}:${i + 1}: ${line.trim().slice(0, 160)}`;
				if (/Intl\.(?:RelativeTimeFormat|ListFormat|DisplayNames|PluralRules)\b/.test(line)) {
					if (!(rel in WORD_INTL_ALLOWED)) violations.push(`${at}: needs the interface language`);
				}
				if (
					/\bformatAgo\(/.test(line) &&
					!rel.endsWith('lib/format.ts') &&
					!/i18n\.locale/.test(line)
				) {
					violations.push(`${at}: formatAgo must be given i18n.locale`);
				}
			});
	}
	expect(violations).toEqual([]);
});

/** Where a box or a small-caps label is built by hand, with the reason (docs/design.md, "Boxes"). */
const BOX_ALLOWED: Record<string, string> = {
	'lib/components/app/section-card.svelte': 'the box itself',
	'lib/components/app/stat-tile.svelte': 'figures',
	'lib/components/app/auth-card.svelte': 'the centred sign-in card',
	'lib/components/stats/expenses-dialog.svelte': 'a list inside a dialog',
	'lib/components/app/conflict-dialog.svelte': 'a table header inside a dialog',
	'lib/components/app/locale-switcher.svelte': 'the language code on the switcher',
	'lib/components/app/sync-sheet.svelte': 'a list inside a sheet',
	'lib/components/app/format-settings.svelte': 'an inset preview inside a section',
	'lib/components/app/file-picker.svelte': 'the dashed drop area',
	'lib/components/groups/categories-section.svelte': 'a fold inside a section',
	'lib/components/groups/group-tabs.svelte': 'tab buttons',
	'lib/components/documents/document-thumbnail.svelte': 'a thumbnail',
	'lib/components/documents/expense-documents-input.svelte': 'the tile of an upload in progress',
	'routes/(public)/landing/+page.svelte': 'the marketing page'
};

/** Option cards (a radio choice styled as a card) are a control, not a box. */
const OPTION_CARD = /\bhas-data-checked:border-primary\b/;
const BOX = /\brounded-(?:md|lg|xl|2xl) border(?![-\w])/;

it('builds boxes and section titles with SectionCard', () => {
	const violations: string[] = [];
	for (const file of files(src)) {
		const rel = relative(src, file);
		if (rel in BOX_ALLOWED || !rel.endsWith('.svelte') || /\/ui\/|^routes\/dev\//.test(rel)) {
			continue;
		}
		readFileSync(file, 'utf8')
			.split('\n')
			.forEach((line, i) => {
				if ((BOX.test(line) && !OPTION_CARD.test(line)) || /\buppercase\b/.test(line)) {
					violations.push(`${rel}:${i + 1}: ${line.trim().slice(0, 160)}`);
				}
			});
	}
	expect(violations).toEqual([]);
});
