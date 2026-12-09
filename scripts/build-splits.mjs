// Compiles the split engine (src/lib/splits) into hooks/lib/splits.js for the PocketBase hooks.
// src/lib/splits/test/build.test.ts fails when the committed file is stale.
import { build } from 'esbuild';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const outfile = `${root}hooks/lib/splits.js`;

export async function buildSplits() {
	const result = await build({
		entryPoints: [`${root}src/lib/splits/index.ts`],
		bundle: true,
		format: 'cjs',
		platform: 'neutral',
		target: 'es2017',
		legalComments: 'none',
		tsconfigRaw: {},
		write: false,
		banner: {
			js: '// Generated from src/lib/splits by `npm run build:splits`. Do not edit.'
		}
	});
	return result.outputFiles[0].text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	await writeFile(outfile, await buildSplits());
}
