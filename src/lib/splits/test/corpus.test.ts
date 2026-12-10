/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { computeOwed, SPLIT_ENGINE_VERSION } from '../index.js';
import {
	digestOfInputs,
	readCorpusFixture,
	writeCorpusFixture,
	type CorpusFixture
} from './corpus-fixture.js';
import { CORPUS_SIZE, CORPUS_VERSION, generateCorpus, PARTICIPANT_POOL } from './corpus.js';
import { violations } from './invariants.js';
import { oracleOwed } from './oracle.js';

const owedInIdOrder = (owed: Map<string, number>) => [...owed.values()];

if (process.env.SPLITS_CORPUS_WRITE === '1') {
	it('writes the corpus fixture from the oracle', () => {
		const inputs = generateCorpus();
		const fixture: CorpusFixture = {
			corpusVersion: CORPUS_VERSION,
			engine: SPLIT_ENGINE_VERSION,
			size: inputs.length,
			inputDigest: digestOfInputs(inputs),
			expected: inputs.map((input) => owedInIdOrder(oracleOwed(input)))
		};
		writeCorpusFixture(fixture);
	});
}

describe('parity corpus', () => {
	const inputs = generateCorpus();
	let cached: CorpusFixture | undefined;
	const loaded = () => (cached ??= readCorpusFixture());

	it('is the size the fixture was made for, from the same generator', () => {
		const fixture = loaded();
		expect(inputs).toHaveLength(CORPUS_SIZE);
		expect(CORPUS_SIZE).toBeGreaterThanOrEqual(10_000);
		expect(fixture.corpusVersion).toBe(CORPUS_VERSION);
		expect(fixture.size).toBe(inputs.length);
		expect(fixture.expected).toHaveLength(inputs.length);
		expect(digestOfInputs(inputs)).toBe(fixture.inputDigest);
	});

	it('covers what the ticket asks for', () => {
		const counts = new Set(inputs.map((c) => c.paidFor.length));
		for (let n = 2; n <= 20; n++) expect(counts.has(n), `n = ${n}`).toBe(true);
		for (const n of [1, 50, 100]) expect(counts.has(n), `n = ${n}`).toBe(true);
		expect(new Set(inputs.map((c) => c.splitMode)).size).toBe(4);
		expect(inputs.some((c) => c.amount < 0)).toBe(true);
		expect(inputs.some((c) => Math.abs(c.amount) === 1_000_000_000)).toBe(true);
		expect(inputs.some((c) => Math.abs(c.amount) === 1)).toBe(true);
		expect(inputs.some((c) => c.amount % 1000 !== 0 && c.amount % 100 !== 0)).toBe(true);
		const ratios = inputs
			.filter((c) => c.splitMode === 'BY_SHARES')
			.map(
				(c) =>
					Math.max(...c.paidFor.map((e) => e.shares)) / Math.min(...c.paidFor.map((e) => e.shares))
			);
		expect(Math.max(...ratios)).toBeGreaterThan(100_000);
	});

	it('uses only the participant pool, with valid route payloads', () => {
		const pool = new Set(PARTICIPANT_POOL);
		for (const c of inputs) {
			expect(c.paidFor.every((e) => pool.has(e.participant) && e.shares > 0)).toBe(true);
			expect(c.seed).toMatch(/^[a-z0-9]{15}$/);
		}
	});

	it('has every expected output equal to the BigInt oracle and the invariants', () => {
		const fixture = loaded();
		inputs.forEach((input, i) => {
			const oracle = owedInIdOrder(oracleOwed(input));
			expect(fixture.expected[i], `case ${i}`).toEqual(oracle);
		});
	});

	it('is answered identically by the engine under Node', () => {
		const fixture = loaded();
		const mismatches: number[] = [];
		inputs.forEach((input, i) => {
			const owed = computeOwed(input);
			if (violations(input, owed).length > 0) mismatches.push(i);
			if (owedInIdOrder(owed).join() !== fixture.expected[i].join()) mismatches.push(i);
		});
		expect(mismatches).toEqual([]);
	});
});
