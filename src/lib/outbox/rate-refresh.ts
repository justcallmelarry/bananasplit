import { convertMinorToGroup, convertMinorToOriginal } from '../currency-conversion.js';
import { getCurrency, type Currency } from '../currency.js';
import type { ExpenseFormValues } from '../schemas.js';
import { computeOwed, SplitError } from '../splits/index.js';

export type RateRefresh =
	| {
			kind: 'changed';
			values: ExpenseFormValues;
			/** The group amount the change moves, or for a reimbursement the amount to transfer. */
			before: number;
			after: number;
			/** `before` and `after` are in the group currency, else in the expense's own currency. */
			inGroupCurrency: boolean;
			/** The per-person amounts were scaled to match the new total. */
			scaledShares: boolean;
	  }
	/** The new rate leaves every stored amount as it is. */
	| { kind: 'same' }
	/** The change is not a foreign-currency one, or cannot be rewritten safely. */
	| { kind: 'skip' };

/**
 * The queued payload of a foreign-currency expense with another rate. Never touches an expense
 * the server has: it only rewrites what is still waiting to be sent.
 *
 * An expense typed in the other currency keeps that amount and gets a new group amount, which
 * EVENLY, BY_SHARES and BY_PERCENTAGE splits follow on their own. BY_AMOUNT shares are group
 * amounts that must add up to the total, so they are scaled in proportion to it. A reimbursement
 * keeps its group amount (it is the balance being settled) and the amount to transfer follows.
 */
export function withRate(
	values: ExpenseFormValues,
	rate: number,
	groupCurrency: Currency,
	seed: string
): RateRefresh {
	if (!values.originalCurrency || values.originalAmount === undefined) return { kind: 'skip' };
	if (!(rate > 0) || !Number.isFinite(rate)) return { kind: 'skip' };
	const other = getCurrency(values.originalCurrency);

	if (values.isReimbursement) {
		const converted = convertMinorToOriginal(Math.abs(values.amount), rate, other, groupCurrency);
		if (converted === null) return { kind: 'skip' };
		const after = values.amount < 0 ? -converted : converted;
		if (after === values.originalAmount) return { kind: 'same' };
		return {
			kind: 'changed',
			values: { ...values, originalAmount: after, conversionRate: rate },
			before: values.originalAmount,
			after,
			inGroupCurrency: false,
			scaledShares: false
		};
	}

	const converted = convertMinorToGroup(
		Math.abs(values.originalAmount),
		rate,
		other,
		groupCurrency
	);
	if (converted === null) return { kind: 'skip' };
	const amount = values.originalAmount < 0 ? -converted : converted;
	if (amount === values.amount) return { kind: 'same' };
	if (amount === 0) return { kind: 'skip' };

	let paidFor = values.paidFor;
	if (values.splitMode === 'BY_AMOUNT') {
		try {
			const scaled = computeOwed({
				seed,
				amount: converted,
				splitMode: 'BY_SHARES',
				paidFor: values.paidFor
			});
			paidFor = values.paidFor.map(({ participant }) => ({
				participant,
				shares: scaled.get(participant) ?? 0
			}));
		} catch (error) {
			if (error instanceof SplitError) return { kind: 'skip' };
			throw error;
		}
	}

	return {
		kind: 'changed',
		values: { ...values, amount, conversionRate: rate, paidFor },
		before: values.amount,
		after: amount,
		inGroupCurrency: true,
		scaledShares: values.splitMode === 'BY_AMOUNT'
	};
}
