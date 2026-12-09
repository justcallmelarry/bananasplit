export type SplitErrorCode =
	| 'invalid-split-mode'
	| 'invalid-amount'
	| 'amount-out-of-range'
	| 'invalid-weight'
	| 'total-weight-out-of-range'
	| 'invalid-count'
	| 'duplicate-participant'
	| 'amount-mismatch';

/** Thrown for input outside the engine's bounds; `code` is stable and meant for callers. */
export class SplitError extends Error {
	readonly code: SplitErrorCode;

	constructor(code: SplitErrorCode, message: string) {
		super(message);
		this.name = 'SplitError';
		this.code = code;
	}
}
