export const RETRY_BASE_MS = 2000;
export const RETRY_MAX_MS = 5 * 60_000;

/**
 * How long to wait before the next try after `failures` failed tries in a row: exponential up to
 * five minutes, then spread out so devices that went offline together do not retry together.
 * `random` is in [0, 1): the delay lands between half and all of the exponential step.
 */
export function retryDelay(failures: number, random: number): number {
	const step = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, failures - 1));
	return Math.round(step / 2 + (step / 2) * random);
}
