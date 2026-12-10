// Measures the tie-break candidates for docs/splits.md. Deterministic: `node scripts/splits-measure.mjs`.
import { buildBundle } from './build-hooks.mjs';

const bundle = { exports: {} };
new Function('module', 'exports', await buildBundle('splits'))(bundle, bundle.exports);
const engine = bundle.exports;

function mulberry32(seed) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
let rand = mulberry32(12);
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const id = () => Array.from({ length: 15 }, () => int(0, 35).toString(36)).join('');

function fnv1a(value) {
	let hash = 0x811c9dc5;
	for (let i = 0; i < value.length; i++) {
		hash ^= value.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return hash >>> 0;
}

/** Spliit's apportion: rows sorted by id, ties rotated by fnv1a(expenseId) % n. */
function spliit(seed, amount, entries) {
	const rows = [...entries].sort((a, b) => (a.participant < b.participant ? -1 : 1));
	const total = rows.reduce((s, r) => s + r.shares, 0);
	const count = rows.length;
	const offset = fnv1a(seed) % count;
	const amounts = [];
	const remainders = [];
	let distributed = 0;
	rows.forEach((r, index) => {
		const exact = amount * r.shares;
		const base = Math.floor(exact / total);
		amounts.push(base);
		distributed += base;
		remainders.push({ index, remainder: exact - base * total });
	});
	remainders.sort((a, b) => {
		if (a.remainder !== b.remainder) return b.remainder - a.remainder;
		const rotate = (i) => (i - offset + count) % count;
		return rotate(a.index) - rotate(b.index);
	});
	for (let i = 0; i < amount - distributed; i++) amounts[remainders[i].index] += 1;
	return new Map(rows.map((r, i) => [r.participant, amounts[i]]));
}

function hashPriority(seed, amount, entries) {
	return engine.computeOwed({ seed, amount, splitMode: 'BY_SHARES', paidFor: entries });
}

/** Sainte-Laguë / Webster: round every quota, then add or remove units by the divisor rule. */
function webster(seed, amount, entries) {
	const total = entries.reduce((sum, e) => sum + e.shares, 0);
	const seats = entries.map((e) => Math.floor((amount * e.shares) / total + 0.5));
	const priority = entries.map((e) => engine.tiePriority(seed, e.participant));
	// Compares w_i / (2 s_i + k) against w_j / (2 s_j + k) without division; ties by priority.
	const higher = (i, j, k) => {
		const a = entries[i].shares * (2 * seats[j] + k);
		const b = entries[j].shares * (2 * seats[i] + k);
		return a !== b ? a > b : priority[i] < priority[j];
	};
	let left = amount - seats.reduce((sum, v) => sum + v, 0);
	for (; left > 0; left--) {
		let best = 0;
		for (let i = 1; i < entries.length; i++) if (higher(i, best, 1)) best = i;
		seats[best]++;
	}
	for (; left < 0; left++) {
		let worst = -1;
		for (let i = 0; i < entries.length; i++) {
			if (seats[i] > 0 && (worst < 0 || higher(worst, i, -1))) worst = i;
		}
		seats[worst]--;
	}
	return new Map(entries.map((e, i) => [e.participant, seats[i]]));
}

/** Round every quota, then put the difference on the last row. */
function roundFixLast(seed, amount, entries) {
	const total = entries.reduce((s, r) => s + r.shares, 0);
	const owed = entries.map((e) => Math.round((amount * e.shares) / total));
	owed[owed.length - 1] += amount - owed.reduce((s, v) => s + v, 0);
	return new Map(entries.map((e, i) => [e.participant, owed[i]]));
}

const candidates = {
	'Spliit rotation': spliit,
	'Hash priority (chosen)': hashPriority,
	'Sainte-Laguë': webster,
	'Round, fix last': roundFixLast
};

const quotaOk = (amount, entries, owed) => {
	const total = entries.reduce((s, r) => s + r.shares, 0);
	return entries.every((e) => {
		const diff = owed.get(e.participant) * total - amount * e.shares;
		return diff < total && diff > -total;
	});
};
const even = (ids) => ids.map((participant) => ({ participant, shares: 100 }));

const rows = [];
for (const [name, split] of Object.entries(candidates)) {
	rand = mulberry32(12);
	// 1. Fairness: 400 groups of 2..20, 1000 even expenses each with a random amount.
	let worstSpread = 0;
	let spreadSum = 0;
	let groups = 0;
	for (let g = 0; g < 400; g++) {
		const ids = Array.from({ length: int(2, 20) }, id);
		const extra = new Map(ids.map((p) => [p, 0]));
		for (let e = 0; e < 1000; e++) {
			const amount = int(1, 20000);
			const owed = split(id(), amount, even(ids));
			const base = Math.floor(amount / ids.length);
			for (const [p, v] of owed) extra.set(p, extra.get(p) + v - base);
		}
		const counts = [...extra.values()];
		const spread = Math.max(...counts) - Math.min(...counts);
		worstSpread = Math.max(worstSpread, spread);
		spreadSum += spread;
		groups++;
	}

	// 2. Stability: drop one participant; does any pair of the others swap who gets the extra unit?
	let flips = 0;
	const trials = 5000;
	for (let t = 0; t < trials; t++) {
		const ids = Array.from({ length: int(3, 20) }, id);
		const seed = id();
		const amount = int(1, 20000);
		const removed = ids[int(0, ids.length - 1)];
		const fewer = ids.filter((p) => p !== removed);
		const before = split(seed, amount, even(ids));
		const after = split(seed, amount, even(fewer));
		const gets = (owed, p) => owed.get(p) > Math.min(...owed.values());
		const flipped = fewer.some((p) =>
			fewer.some((q) => gets(before, p) && !gets(before, q) && gets(after, q) && !gets(after, p))
		);
		if (flipped) flips++;
	}

	// 3. Quota and evenness: random weighted splits and even splits.
	let quotaViolations = 0;
	let evenViolations = 0;
	let sumErrors = 0;
	const cases = 20000;
	for (let c = 0; c < cases; c++) {
		const n = int(2, 20);
		const ids = Array.from({ length: n }, id);
		const weighted = ids.map((participant) => ({
			participant,
			shares: rand() < 0.1 ? int(1, 400_000) : int(1, 10) * 100
		}));
		const amount = int(1, 2000);
		const owed = split(id(), amount, weighted);
		if (!quotaOk(amount, weighted, owed)) quotaViolations++;
		if ([...owed.values()].reduce((s, v) => s + v, 0) !== amount) sumErrors++;
		const evenOwed = [...split(id(), amount, even(ids)).values()];
		if (Math.max(...evenOwed) - Math.min(...evenOwed) > 1) evenViolations++;
	}
	rows.push(
		`| ${name} | ${(spreadSum / groups).toFixed(1)} | ${worstSpread} | ${((100 * flips) / trials).toFixed(1)} % | ${((100 * quotaViolations) / cases).toFixed(2)} % | ${((100 * evenViolations) / cases).toFixed(2)} % | ${sumErrors} |`
	);
}
console.log(
	'| Candidate | Mean extra-unit spread | Worst spread | Order flips on removal | Quota violations | Even split spread > 1 | Sum errors |'
);
console.log('| --- | --- | --- | --- | --- | --- | --- |');
console.log(rows.join('\n'));
