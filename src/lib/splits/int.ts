/**
 * The engine's only division. Exact for 0 <= x, 0 < d and x + d <= Number.MAX_SAFE_INTEGER.
 *
 * The double quotient has a relative error of at most 2^-53, so an absolute error below
 * x / (d * 2^53) < 1 / d. A quotient that is not an integer is at least 1 / d away from the
 * nearest one, so `Math.floor` never lands on the wrong side and needs no correction. `q * d <= x`
 * is a safe integer, so the remainder is exact too.
 */
export function divMod(x: number, d: number): [quotient: number, remainder: number] {
	const q = Math.floor(x / d);
	return [q, x - q * d];
}

/** Negates without producing -0, which would make equal maps compare unequal. */
export function negate(x: number): number {
	return x === 0 ? 0 : -x;
}
