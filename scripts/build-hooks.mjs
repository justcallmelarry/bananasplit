// Compiles the TypeScript modules the PocketBase hooks share with the frontend into hooks/lib.
// src/lib/hooks-bundles.test.ts fails when a committed bundle is stale.
import { build } from 'esbuild';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Bundle name -> entry point. Each becomes hooks/lib/<name>.js, loaded with require(). */
export const bundles = {
	splits: 'src/lib/splits/index.ts',
	validation: 'src/lib/validation/index.ts',
	recurrence: 'src/lib/groups/recurrence.ts',
	spliit: 'src/lib/import/spliit.ts'
};

/**
 * Files built from data rather than bundled from a module. `push-messages` carries the `Push`
 * messages of every locale, because the hooks write the notification text in the recipient's
 * language.
 */
export const generated = {
	'push-messages': generatePushMessages
};

/** @param {unknown} tree @param {string} prefix @param {Record<string, string>} into */
function flatten(tree, prefix = '', into = {}) {
	if (typeof tree === 'string') {
		into[prefix] = tree;
	} else if (tree && typeof tree === 'object') {
		for (const [key, value] of Object.entries(tree))
			flatten(value, prefix ? `${prefix}.${key}` : key, into);
	}
	return into;
}

async function generatePushMessages() {
	const directory = `${root}src/lib/i18n/messages`;
	/** @type {Record<string, Record<string, string>>} */
	const catalogs = {};
	for (const file of (await readdir(directory)).filter((f) => f.endsWith('.json')).sort()) {
		const messages = flatten(
			JSON.parse(await readFile(`${directory}/${file}`, 'utf8')).Push,
			'Push'
		);
		if (Object.keys(messages).length > 0) catalogs[file.slice(0, -'.json'.length)] = messages;
	}
	return `// Generated from src/lib/i18n/messages by \`npm run build:hooks\`. Do not edit.
module.exports = ${JSON.stringify(catalogs, null, '\t')};
`;
}

/** Every file under hooks/lib that this script writes. */
export const names = () => [...Object.keys(bundles), ...Object.keys(generated)];

/** @param {string} name */
export const outfile = (name) => `${root}hooks/lib/${name}.js`;

/** @param {string} name */
export async function buildBundle(name) {
	if (name in generated) return generated[/** @type {keyof typeof generated} */ (name)]();
	const entry = bundles[/** @type {keyof typeof bundles} */ (name)];
	const result = await build({
		entryPoints: [`${root}${entry}`],
		bundle: true,
		format: 'cjs',
		platform: 'neutral',
		target: 'es2017',
		legalComments: 'none',
		tsconfigRaw: {},
		write: false,
		banner: {
			js: `// Generated from ${entry} by \`npm run build:hooks\`. Do not edit.`
		}
	});
	return result.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	for (const name of names()) {
		await writeFile(outfile(name), await buildBundle(name));
	}
}
