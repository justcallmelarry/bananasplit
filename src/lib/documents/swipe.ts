const MIN_DISTANCE = 48;

/** Which way a horizontal drag steps through documents: dragging towards the start shows the next one. */
export function swipeStep(dx: number, dy: number, rtl: boolean): -1 | 0 | 1 {
	if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
	const towardsEnd = dx < 0 !== rtl;
	return towardsEnd ? 1 : -1;
}
