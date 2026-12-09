/**
 * The engine's only division. Exact for 0 <= x, 0 < d and x + d <= Number.MAX_SAFE_INTEGER: the
 * double quotient is off by at most one, and the remainder check corrects it, so no rounding of
 * money depends on floating point.
 */
export function divMod(x: number, d: number): [quotient: number, remainder: number] {
	let q = Math.floor(x / d);
	let r = x - q * d;
	while (r < 0) {
		q -= 1;
		r += d;
	}
	while (r >= d) {
		q += 1;
		r -= d;
	}
	return [q, r];
}

/** Negates without producing -0, which would make equal maps compare unequal. */
export function negate(x: number): number {
	return x === 0 ? 0 : -x;
}
