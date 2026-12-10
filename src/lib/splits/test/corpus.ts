import type { SplitEntry, SplitInput } from '../engine.js';
import { MAX_AMOUNT, MAX_TOTAL_WEIGHT } from '../engine.js';
import type { SplitMode } from '../../types.js';

/**
 * The cross-runtime parity corpus (bananasplit#59): a deterministic list of valid split inputs
 * that every runtime must answer identically. Only the inputs' generator lives in code; the
 * expected outputs, computed by the BigInt oracle, are frozen in `corpus.expected.json.gz`.
 *
 * Every case is a valid payload for the expense write route (positive weights, at most 100
 * participants, |amount| within the cap), with participants drawn from a fixed pool of 100 ids
 * that the integration test creates in one group.
 */
export const CORPUS_VERSION = 1;
export const CORPUS_SIZE = 10_000;

function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export type Random = ReturnType<typeof makeRandom>;

export function makeRandom(seed: number) {
	const next = mulberry32(seed);
	return {
		next,
		int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
		pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)],
		id(): string {
			let out = '';
			for (let i = 0; i < 15; i++) out += ALPHABET[Math.floor(next() * 36)];
			return out;
		},
		shuffle<T>(items: readonly T[]): T[] {
			const out = [...items];
			for (let i = out.length - 1; i > 0; i--) {
				const j = Math.floor(next() * (i + 1));
				[out[i], out[j]] = [out[j], out[i]];
			}
			return out;
		}
	};
}

/** 100 fixed record-id-shaped participant ids. */
export const PARTICIPANT_POOL: readonly string[] = (() => {
	const random = makeRandom(0x5eed);
	const seen = new Set<string>();
	while (seen.size < 100) seen.add(random.id());
	return [...seen];
})();

/** How many participants: mostly 2..20, plus the schema's single and large cases. */
function participantCount(random: Random): number {
	const roll = random.next();
	if (roll < 0.04) return 1;
	if (roll < 0.1) return random.pick([50, 100, 99, 64]);
	return random.int(2, 20);
}

/** Amounts as 0-, 2- and 3-decimal currencies produce them, up to the cap, both signs. */
function amountFor(random: Random): number {
	const magnitude = (() => {
		switch (random.int(0, 9)) {
			case 0:
				return random.pick([1, 2, 3, 99, 100, 101, MAX_AMOUNT, MAX_AMOUNT - 1, MAX_AMOUNT - 7]);
			case 1:
				return random.int(1, 2000);
			case 2:
				return random.int(1, 1_000_000);
			case 3:
				return random.int(1, 100_000) * 100;
			case 4:
				return random.int(1, 100_000) * 1000 + random.int(0, 999);
			case 5:
				return random.int(1, 1000) * 1000;
			case 6:
				return random.int(1, MAX_AMOUNT);
			case 7:
				return random.int(1, 50_000);
			case 8:
				return random.int(MAX_AMOUNT - 1_000_000, MAX_AMOUNT);
			default:
				return random.int(1, 10_000);
		}
	})();
	return random.next() < 0.2 ? -magnitude : magnitude;
}

/** `n` positive integers summing to `total` (needs total >= n). */
function positiveParts(random: Random, total: number, n: number): number[] {
	const extra = total - n;
	const points = Array.from({ length: n - 1 }, () => random.int(0, extra)).sort((a, b) => a - b);
	const edges = [0, ...points, extra];
	return edges.slice(1).map((edge, i) => edge - edges[i] + 1);
}

function weights(random: Random, mode: SplitMode, n: number, amount: number): number[] {
	switch (mode) {
		case 'EVENLY':
			return Array.from({ length: n }, () => 100);
		case 'BY_PERCENTAGE':
			return positiveParts(random, 10_000, n);
		case 'BY_AMOUNT':
			return positiveParts(random, Math.abs(amount), n);
		case 'BY_SHARES': {
			const ceiling = Math.floor(MAX_TOTAL_WEIGHT / n);
			switch (random.int(0, 3)) {
				case 0:
					return Array.from({ length: n }, () => random.pick([100, 200, 150, 50, 300]));
				case 1:
					// extreme ratio: one participant dwarfs the rest
					return Array.from({ length: n }, (_, i) =>
						i === 0 ? Math.min(ceiling, 1_000_000) : random.int(1, 3)
					);
				case 2:
					return Array.from({ length: n }, () => random.int(1, Math.min(ceiling, 100_000)));
				default:
					return Array.from({ length: n }, () => random.int(1, Math.min(ceiling, 5000)));
			}
		}
	}
}

export function generateCorpus(size = CORPUS_SIZE, seed = 0xc0ffee + CORPUS_VERSION): SplitInput[] {
	const random = makeRandom(seed);
	const modes: SplitMode[] = ['EVENLY', 'BY_SHARES', 'BY_PERCENTAGE', 'BY_AMOUNT'];
	const cases: SplitInput[] = [];
	while (cases.length < size) {
		const mode = modes[cases.length % modes.length];
		const amount = amountFor(random);
		// BY_AMOUNT and BY_PERCENTAGE need a positive part for each participant
		let n = participantCount(random);
		if (mode === 'BY_AMOUNT') n = Math.min(n, Math.abs(amount));
		const ids = random.shuffle(PARTICIPANT_POOL).slice(0, n);
		const shares = weights(random, mode, n, amount);
		const paidFor: SplitEntry[] = ids.map((participant, i) => ({ participant, shares: shares[i] }));
		cases.push({ seed: random.id(), amount, splitMode: mode, paidFor });
	}
	return cases;
}
