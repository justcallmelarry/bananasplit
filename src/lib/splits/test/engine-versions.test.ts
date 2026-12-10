/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPLIT_ENGINE_VERSION } from '../index.js';
import golden from './splits.golden.json';
import { readCorpusFixture } from './corpus-fixture.js';
import versions from './engine-versions.json';

const docs = readFileSync(new URL('../../../../docs/splits.md', import.meta.url), 'utf8');

function digestOfFrozenOutputs(): string {
	const fixture = readCorpusFixture();
	return createHash('sha256')
		.update(JSON.stringify({ golden, expected: fixture.expected }))
		.digest('hex');
}

describe('engine version regression guard', () => {
	it('registers the current engine version with the digest of its frozen outputs', () => {
		expect(
			versions[SPLIT_ENGINE_VERSION as keyof typeof versions],
			`${SPLIT_ENGINE_VERSION} has no entry in engine-versions.json: if the outputs changed on purpose, bump SPLIT_ENGINE_VERSION, regenerate the fixtures, register the new digest and add a migration note to docs/splits.md`
		).toBeDefined();
		expect(
			digestOfFrozenOutputs(),
			`the frozen outputs changed without bumping SPLIT_ENGINE_VERSION (${SPLIT_ENGINE_VERSION})`
		).toBe(versions[SPLIT_ENGINE_VERSION as keyof typeof versions]);
	});

	it('keeps the golden file and the corpus fixture on the current version', () => {
		expect(golden.version).toBe(SPLIT_ENGINE_VERSION);
		expect(readCorpusFixture().engine).toBe(SPLIT_ENGINE_VERSION);
	});

	it.each(Object.keys(versions))('has a migration note for %s in docs/splits.md', (version) => {
		expect(docs).toContain(`### ${version}`);
	});
});
