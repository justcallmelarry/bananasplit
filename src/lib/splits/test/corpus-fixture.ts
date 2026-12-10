/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

export const CORPUS_FILE = new URL('./corpus.expected.json.gz', import.meta.url);

export type CorpusFixture = {
	corpusVersion: number;
	engine: string;
	size: number;
	/** sha256 of the generated inputs, so a change of the generator is noticed. */
	inputDigest: string;
	/** For each case, the owed amounts in participant id order. */
	expected: number[][];
};

export function digestOfInputs(inputs: unknown): string {
	return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
}

export function readCorpusFixture(): CorpusFixture {
	return JSON.parse(gunzipSync(readFileSync(CORPUS_FILE)).toString('utf8'));
}

export function writeCorpusFixture(fixture: CorpusFixture) {
	writeFileSync(CORPUS_FILE, gzipSync(JSON.stringify(fixture), { level: 9 }));
}
