import type { Currency } from './currency.js';
import { parseDecimalInput, parseMoneyInput, type ParseMoneyError } from './money.js';
import { EVEN_SHARE, SHARE_SCALE_DIGITS } from './rules.js';
import type { SplitMode } from './types.js';

/**
 * Converts what the user typed for a participant's share into the stored integer weight, shared
 * by the expense form schema and the split engine:
 * - EVENLY: always 100;
 * - BY_SHARES: the share count x 100 ("1.5" -> 150), rounded half away from zero;
 * - BY_PERCENTAGE: the percentage x 100 ("33.33" -> 3333), rounded the same way;
 * - BY_AMOUNT: minor units of the group currency ("12.30" -> 1230), exact.
 *
 * A number is taken as an already-normalized weight. An empty string is 0.
 */
export function normalizeShare(
	splitMode: SplitMode,
	input: string | number,
	context: { currency: Currency; formatLocale?: string }
): { ok: true; shares: number } | { ok: false; error: ParseMoneyError } {
	if (splitMode === 'EVENLY') return { ok: true, shares: EVEN_SHARE };
	if (typeof input === 'number') {
		return Number.isSafeInteger(input)
			? { ok: true, shares: input }
			: { ok: false, error: 'invalid' };
	}
	if (input.trim() === '') return { ok: true, shares: 0 };
	const result =
		splitMode === 'BY_AMOUNT'
			? parseMoneyInput(input, context.currency, { formatLocale: context.formatLocale })
			: parseDecimalInput(input, SHARE_SCALE_DIGITS, {
					formatLocale: context.formatLocale,
					round: true,
					strip: splitMode === 'BY_PERCENTAGE' ? ['%'] : []
				});
	return result.ok ? { ok: true, shares: result.amount } : result;
}
