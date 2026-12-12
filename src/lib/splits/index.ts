export {
	computeOwed,
	distribute,
	evenPercentages,
	MAX_AMOUNT,
	MAX_PARTICIPANTS,
	MAX_TOTAL_WEIGHT,
	SPLIT_ENGINE_VERSION,
	type SplitEntry,
	type SplitInput
} from './engine.js';
export { SplitError, type SplitErrorCode } from './errors.js';
export { tiePriority } from './hash.js';
export { spliitShares, type SpliitShareInput } from './spliit/compat.js';
