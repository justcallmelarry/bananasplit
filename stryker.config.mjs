/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
	testRunner: 'vitest',
	vitest: { configFile: 'vitest.mutation.config.ts' },
	mutate: [
		'src/lib/splits/engine.ts',
		'src/lib/splits/hash.ts',
		'src/lib/splits/int.ts',
		'src/lib/shares.ts',
		'src/lib/balances.ts'
	],
	coverageAnalysis: 'perTest',
	thresholds: { high: 98, low: 95, break: 95 },
	reporters: ['clear-text', 'progress', 'html', 'json'],
	htmlReporter: { fileName: 'reports/mutation/index.html' },
	jsonReporter: { fileName: 'reports/mutation/mutation.json' },
	tempDirName: '.stryker-tmp',
	cleanTempDir: true,
	timeoutMS: 30_000,
	disableTypeChecks: '{src,tests}/**/*.ts'
};
