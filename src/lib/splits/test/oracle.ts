/**
 * An independent reference for the split engine, written differently on purpose: BigInt
 * arithmetic throughout, exact rational quotas, the hash computed with BigInt modular arithmetic,
 * and leftover units handed out one at a time by repeated selection instead of a sort. Test use
 * only.
 */
import type { SplitInput } from '../engine.js';

const MOD32 = 1n << 32n;

function mul32(a: bigint, b: bigint): bigint {
	return (a * b) % MOD32;
}

export function oraclePriority(seed: string, key: string): bigint {
	let h = 2166136261n;
	const text = `${seed}\u0000${key}`;
	for (const unit of Array.from({ length: text.length }, (_, i) => text.charCodeAt(i))) {
		h = mul32(h ^ BigInt(unit), 16777619n);
	}
	h ^= h >> 16n;
	h = mul32(h, 0x85ebca6bn);
	h ^= h >> 13n;
	h = mul32(h, 0xc2b2ae35n);
	h ^= h >> 16n;
	return h;
}

type Candidate = { weight: bigint; quota: [bigint, bigint]; priority: bigint; id: string };

/** True when `a` should receive a leftover unit before `b`. */
function before(a: Candidate, b: Candidate): boolean {
	// Remainder of the quota as a fraction of one unit; all quotas share the same denominator.
	const ra = a.quota[0] % a.quota[1];
	const rb = b.quota[0] % b.quota[1];
	if (ra !== rb) return ra > rb;
	if (a.weight !== b.weight) return a.weight > b.weight;
	if (a.priority !== b.priority) return a.priority < b.priority;
	return a.id < b.id;
}

function allocate(magnitude: bigint, candidates: Candidate[]): Map<string, bigint> {
	const result = new Map<string, bigint>();
	for (const c of candidates) result.set(c.id, c.quota[0] / c.quota[1]);
	let left = magnitude - [...result.values()].reduce((s, v) => s + v, 0n);
	const pool = [...candidates];
	while (left > 0n) {
		let best = 0;
		for (let i = 1; i < pool.length; i++) if (before(pool[i], pool[best])) best = i;
		const [winner] = pool.splice(best, 1);
		result.set(winner.id, result.get(winner.id)! + 1n);
		left -= 1n;
	}
	return result;
}

export function oracleOwed(input: SplitInput): Map<string, number> {
	const amount = BigInt(input.amount);
	const magnitude = amount < 0n ? -amount : amount;
	const sign = amount < 0n ? -1n : 1n;
	const weights = input.paidFor.map((e) => BigInt(input.splitMode === 'EVENLY' ? 1 : e.shares));
	const total = weights.reduce((s, w) => s + w, 0n);

	let owed: Map<string, bigint>;
	if (input.splitMode === 'BY_AMOUNT') {
		if (total !== magnitude) throw new Error('amount-mismatch');
		owed = new Map(input.paidFor.map((e, i) => [e.participant, weights[i]]));
	} else if (total === 0n) {
		owed = new Map(input.paidFor.map((e) => [e.participant, 0n]));
	} else {
		owed = allocate(
			magnitude,
			input.paidFor.map((e, i) => ({
				weight: weights[i],
				quota: [magnitude * weights[i], total],
				priority: oraclePriority(input.seed, e.participant),
				id: e.participant
			}))
		);
	}
	const ids = input.paidFor.map((e) => e.participant).sort();
	return new Map(ids.map((id) => [id, Number(sign * owed.get(id)!) || 0]));
}

export function oracleDistribute(amount: number, count: number, seed?: string): number[] {
	if (count === 0) return [];
	const magnitude = BigInt(amount < 0 ? -amount : amount);
	const keys = Array.from({ length: count }, (_, i) => String(i));
	const owed = allocate(
		magnitude,
		keys.map((id, i) => ({
			weight: 1n,
			quota: [magnitude, BigInt(count)],
			priority: seed === undefined ? BigInt(i) : oraclePriority(seed, id),
			id: id.padStart(4, '0')
		}))
	);
	const values = [...owed.values()];
	return values.map((v) => (amount < 0 ? Number(-v) || 0 : Number(v)));
}
