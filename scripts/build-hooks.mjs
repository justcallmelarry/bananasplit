// Compiles the TypeScript modules the PocketBase hooks share with the frontend into hooks/lib.
// src/lib/hooks-bundles.test.ts fails when a committed bundle is stale.
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Bundle name -> entry point. Each becomes hooks/lib/<name>.js, loaded with require(). */
export const bundles = {
	splits: 'src/lib/splits/index.ts',
	validation: 'src/lib/validation/index.ts',
	recurrence: 'src/lib/groups/recurrence.ts',
	spliit: 'src/lib/import/spliit.ts'
};

/** @param {string} name */
export const outfile = (name) => `${root}hooks/lib/${name}.js`;

/** @param {keyof typeof bundles} name */
export async function buildBundle(name) {
	const entry = bundles[name];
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
	for (const name of /** @type {(keyof typeof bundles)[]} */ (Object.keys(bundles))) {
		await writeFile(outfile(name), await buildBundle(name));
	}
}
