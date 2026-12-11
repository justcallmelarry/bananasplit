import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IntlMessageFormat } from 'intl-messageformat';

const MESSAGES = new URL('../src/lib/i18n/messages/', import.meta.url).pathname;
const SRC = new URL('../src/', import.meta.url).pathname;
const BASE = 'en-US.json';

const flatten = (tree, prefix = '', out = {}) => {
	for (const [key, value] of Object.entries(tree)) {
		if (typeof value === 'object' && value !== null) flatten(value, `${prefix}${key}.`, out);
		else out[`${prefix}${key}`] = value;
	}
	return out;
};

function argumentsOf(message, locale) {
	const names = new Set();
	const walk = (elements) => {
		for (const element of elements) {
			if (element.type !== 0 && element.type !== 7) names.add(element.value);
			if (element.options) for (const option of Object.values(element.options)) walk(option.value);
			if (element.children) walk(element.children);
		}
	};
	walk(new IntlMessageFormat(message, locale).getAst());
	return names;
}

function sourceFiles(dir) {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return entry.name === 'messages' ? [] : sourceFiles(path);
		return /\.(ts|svelte)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
	});
}

const errors = [];
const english = flatten(JSON.parse(readFileSync(MESSAGES + BASE, 'utf8')));
const englishKeys = new Set(Object.keys(english));

const englishArgs = new Map();
for (const [key, message] of Object.entries(english)) {
	try {
		englishArgs.set(key, argumentsOf(message, 'en-US'));
	} catch (error) {
		errors.push(`${BASE}: ${key} is not valid ICU (${error.message})`);
	}
}

for (const file of readdirSync(MESSAGES).filter(
	(name) => name.endsWith('.json') && name !== BASE
)) {
	const locale = file.replace(/\.json$/, '');
	for (const [key, message] of Object.entries(
		flatten(JSON.parse(readFileSync(MESSAGES + file, 'utf8')))
	)) {
		if (!englishKeys.has(key)) {
			errors.push(`${file}: ${key} is not in ${BASE}`);
			continue;
		}
		try {
			const extra = [...argumentsOf(message, locale)].filter(
				(name) => !englishArgs.get(key)?.has(name)
			);
			if (extra.length)
				errors.push(`${file}: ${key} uses {${extra.join('}, {')}} which ${BASE} does not`);
		} catch (error) {
			errors.push(`${file}: ${key} is not valid ICU (${error.message})`);
		}
	}
}

const patterns = [/\bm(?:Try)?\(\s*(['"])([A-Za-z0-9_.]+)\1/g, /\bm(?:Try)?\(\s*`([^`]*)`(\s*,)?/g];
const templates = [];
const referenced = new Set();
for (const file of sourceFiles(SRC)) {
	const text = readFileSync(file, 'utf8');
	for (const [, , key] of text.matchAll(patterns[0])) {
		referenced.add(key);
		if (!englishKeys.has(key))
			errors.push(`${file.replace(SRC, 'src/')}: ${key} is not in ${BASE}`);
	}
	for (const [, template, values] of text.matchAll(patterns[1]))
		templates.push([file, template, Boolean(values)]);
	for (const [, , key] of text.matchAll(/(['"])([A-Z][A-Za-z]+(?:\.[A-Za-z0-9_]+)+)\1/g))
		if (englishKeys.has(key)) referenced.add(key);
}
for (const [file, template, hasValues] of templates) {
	const pattern = new RegExp(
		`^${template
			.split(/\$\{[^}]*\}/)
			.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
			.join('[^.]+')}$`
	);
	const matches = [...englishKeys].filter((key) => pattern.test(key));
	if (!matches.length) errors.push(`${file.replace(SRC, 'src/')}: no key matches \`${template}\``);
	for (const key of matches) referenced.add(key);
	const needing = matches.filter((key) => englishArgs.get(key)?.size);
	if (needing.length && !hasValues) {
		errors.push(
			`${file.replace(SRC, 'src/')}: \`${template}\` can reach ${needing[0]}, which takes arguments, but passes none`
		);
	}
}

const unused = [...englishKeys].filter((key) => !referenced.has(key));
if (unused.length) console.log(`Unreferenced keys:\n  ${unused.join('\n  ')}`);

if (errors.length) {
	console.error(errors.join('\n'));
	process.exit(1);
}
console.log(
	`i18n ok: ${englishKeys.size} messages, ${readdirSync(MESSAGES).length - 1} other locales`
);
