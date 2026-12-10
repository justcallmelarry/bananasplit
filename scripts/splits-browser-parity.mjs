// Runs the split parity corpus (bananasplit#59) in a real Chromium against the frozen BigInt-oracle
// fixture, using the engine bundled exactly as the SPA ships it.
// Usage: node scripts/splits-browser-parity.mjs   (CHROME_PATH overrides the browser binary)
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('..', import.meta.url));

const bundle = await build({
	stdin: {
		contents: `
			import { computeOwed, SPLIT_ENGINE_VERSION } from './src/lib/splits/index.ts';
			import { generateCorpus } from './src/lib/splits/test/corpus.ts';
			const inputs = generateCorpus();
			window.parity = {
				engine: SPLIT_ENGINE_VERSION,
				size: inputs.length,
				run(from, to) {
					return inputs.slice(from, to).map((input) => [...computeOwed(input).values()]);
				}
			};
		`,
		resolveDir: root,
		loader: 'ts'
	},
	bundle: true,
	format: 'iife',
	platform: 'browser',
	target: 'es2022',
	tsconfigRaw: {},
	write: false
});

const fixture = JSON.parse(
	gunzipSync(readFileSync(`${root}src/lib/splits/test/corpus.expected.json.gz`)).toString('utf8')
);

const browser = await chromium.launch({
	executablePath: process.env.CHROME_PATH || undefined,
	headless: true
});

let failures = 0;
try {
	const page = await browser.newPage();
	await page.setContent('<!doctype html><html><body></body></html>');
	await page.addScriptTag({ content: bundle.outputFiles[0].text });

	const info = await page.evaluate(() => ({
		engine: window.parity.engine,
		size: window.parity.size,
		userAgent: navigator.userAgent
	}));
	console.log(`browser: ${info.userAgent}`);

	if (info.engine !== fixture.engine || info.size !== fixture.size) {
		console.error(
			`FAIL engine/size: browser ${info.engine}/${info.size}, fixture ${fixture.engine}/${fixture.size}`
		);
		process.exit(1);
	}

	const chunk = 500;
	for (let from = 0; from < info.size; from += chunk) {
		const to = Math.min(from + chunk, info.size);
		const owed = await page.evaluate(([a, b]) => window.parity.run(a, b), [from, to]);
		owed.forEach((amounts, offset) => {
			const index = from + offset;
			if (amounts.join() !== fixture.expected[index].join()) {
				failures++;
				if (failures <= 10) console.error(`FAIL case ${index}`);
			}
		});
	}
} finally {
	await browser.close();
}

if (failures > 0) {
	console.error(`${failures} of ${fixture.size} cases differ from the oracle`);
	process.exit(1);
}
console.log(`browser parity: all ${fixture.size} cases match the oracle (${fixture.engine})`);
