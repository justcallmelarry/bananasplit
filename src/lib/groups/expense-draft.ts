import type { Currency } from '../currency.js';
import type { ExpenseRow } from '../db/types.js';
import { formatDecimalInput, parseMoneyInput } from '../money.js';
import { normalizeShare } from '../shares.js';
import type { ExpenseFormInput, SplittingOptions } from '../schemas.js';
import { EVEN_SHARE, PERCENT_TOTAL, SHARE_SCALE_DIGITS } from '../rules.js';
import { computeOwed, evenPercentages, SplitError } from '../splits/index.js';
import type { RecurrenceRule, SplitMode } from '../types.js';

export type DraftContext = { currency: Currency; formatLocale?: string };

/** One participant's line in the split: whether they are in it and what they typed as a share. */
export type DraftRow = { participant: string; included: boolean; shares: string };

/**
 * What the form edits, as the text the user sees. Everything the form has no field for yet
 * (multi-currency, documents) rides along in `carried`, so saving an edit does not drop it.
 */
export type ExpenseDraft = {
	expenseDate: string;
	title: string;
	category: string;
	amount: string;
	paidBy: string;
	splitMode: SplitMode;
	rows: DraftRow[];
	isReimbursement: boolean;
	notes: string;
	recurrenceRule: RecurrenceRule;
	saveDefaultSplittingOptions: boolean;
	carried: {
		originalAmount?: number;
		originalCurrency: string;
		conversionRate?: number;
		documents: string[];
	};
};

const NO_CARRIED: ExpenseDraft['carried'] = { originalCurrency: '', documents: [] };

/** A share weight as the text for its field in `mode`. */
export function sharesText(mode: SplitMode, shares: number, context: DraftContext): string {
	const { formatLocale, currency } = context;
	if (mode === 'EVENLY') return '';
	if (mode === 'BY_AMOUNT') {
		return formatDecimalInput(shares, currency.decimal_digits, { formatLocale });
	}
	return formatDecimalInput(shares, SHARE_SCALE_DIGITS, { formatLocale, trim: true });
}

function rowsFor(
	participants: readonly { id: string }[],
	paidFor: readonly { participant: string; shares: number }[],
	mode: SplitMode,
	context: DraftContext
): DraftRow[] {
	const shares = new Map(paidFor.map((entry) => [entry.participant, entry.shares]));
	return participants.map(({ id }) => ({
		participant: id,
		included: shares.has(id),
		shares: shares.has(id) ? sharesText(mode, shares.get(id)!, context) : ''
	}));
}

/** The blank form: the active participant paid, and the saved default split (else everyone) applies. */
export function newDraft(input: {
	participants: readonly { id: string }[];
	activeParticipantId?: string;
	today: string;
	defaults?: SplittingOptions | null;
	context: DraftContext;
}): ExpenseDraft {
	const { participants, defaults, context } = input;
	const known = new Set(participants.map((p) => p.id));
	const saved = defaults?.paidFor?.filter((entry) => known.has(entry.participant)) ?? [];
	const useDefaults = defaults !== null && defaults !== undefined && saved.length > 0;
	const splitMode = useDefaults ? defaults.splitMode : 'EVENLY';
	const paidFor = useDefaults
		? saved
		: participants.map(({ id }) => ({ participant: id, shares: EVEN_SHARE }));

	return {
		expenseDate: input.today,
		title: '',
		category: '',
		amount: '',
		paidBy:
			input.activeParticipantId && known.has(input.activeParticipantId)
				? input.activeParticipantId
				: (participants[0]?.id ?? ''),
		splitMode,
		rows: rowsFor(participants, paidFor, splitMode, context),
		isReimbursement: false,
		notes: '',
		recurrenceRule: 'NONE',
		saveDefaultSplittingOptions: false,
		carried: { ...NO_CARRIED, documents: [] }
	};
}

/** A payment from `from` to `to`: a reimbursement expense for exactly that one participant. */
export function reimbursementDraft(input: {
	from: string;
	to: string;
	/** Minor units, positive. */
	amount: number;
	participants: readonly { id: string }[];
	today: string;
	title: string;
	context: DraftContext;
}): ExpenseDraft {
	const { participants, context } = input;
	return {
		expenseDate: input.today,
		title: input.title,
		category: '',
		amount: formatDecimalInput(input.amount, context.currency.decimal_digits, {
			formatLocale: context.formatLocale
		}),
		paidBy: input.from,
		splitMode: 'EVENLY',
		rows: participants.map(({ id }) => ({
			participant: id,
			included: id === input.to,
			shares: ''
		})),
		isReimbursement: true,
		notes: '',
		recurrenceRule: 'NONE',
		saveDefaultSplittingOptions: false,
		carried: { ...NO_CARRIED, documents: [] }
	};
}

/**
 * The form for an existing expense. A duplicate keeps everything but what belongs to the original
 * record: its documents and its external reference are not copied.
 */
export function draftFromExpense(
	expense: ExpenseRow,
	participants: readonly { id: string }[],
	context: DraftContext,
	options: { documents?: readonly string[]; duplicate?: boolean } = {}
): ExpenseDraft {
	const { currency, formatLocale } = context;
	return {
		expenseDate: expense.expense_date,
		title: expense.title,
		category: expense.category,
		amount: formatDecimalInput(expense.amount, currency.decimal_digits, { formatLocale }),
		paidBy: expense.paid_by,
		splitMode: expense.split_mode,
		rows: rowsFor(participants, expense.paid_for, expense.split_mode, context),
		isReimbursement: expense.is_reimbursement,
		notes: expense.notes,
		recurrenceRule: expense.recurrence_rule,
		saveDefaultSplittingOptions: false,
		carried: {
			originalAmount: expense.original_amount === 0 ? undefined : expense.original_amount,
			originalCurrency: expense.original_currency,
			conversionRate: expense.conversion_rate === 0 ? undefined : expense.conversion_rate,
			documents: options.duplicate ? [] : [...(options.documents ?? [])]
		}
	};
}

/** The draft as the schema's input; the schema parses the text, so nothing is parsed twice. */
export function draftInput(draft: ExpenseDraft): ExpenseFormInput {
	const { carried } = draft;
	return {
		expenseDate: draft.expenseDate,
		title: draft.title,
		category: draft.category,
		amount: draft.amount,
		originalAmount: carried.originalAmount,
		originalCurrency: carried.originalCurrency,
		conversionRate: carried.conversionRate,
		paidBy: draft.paidBy,
		paidFor: draft.rows
			.filter((row) => row.included)
			.map(({ participant, shares }) => ({
				participant,
				shares: draft.splitMode === 'EVENLY' ? EVEN_SHARE : shares
			})),
		splitMode: draft.splitMode,
		saveDefaultSplittingOptions: draft.saveDefaultSplittingOptions,
		isReimbursement: draft.isReimbursement,
		documents: carried.documents,
		notes: draft.notes,
		recurrenceRule: draft.recurrenceRule
	};
}

/**
 * Each included participant's owed amount in minor units, computed by the same engine and with
 * the same id the server will use, so it is the stored amount. Null while the amount or the
 * shares are not (yet) a valid split.
 */
export function previewOwed(
	draft: ExpenseDraft,
	expenseId: string,
	context: DraftContext
): Map<string, number> | null {
	const amount = parseMoneyInput(draft.amount, context.currency, {
		formatLocale: context.formatLocale
	});
	if (!amount.ok || amount.amount === 0) return null;

	const paidFor: { participant: string; shares: number }[] = [];
	for (const row of draft.rows) {
		if (!row.included) continue;
		const shares = normalizeShare(draft.splitMode, row.shares, context);
		if (!shares.ok) return null;
		paidFor.push({ participant: row.participant, shares: shares.shares });
	}
	if (paidFor.length === 0) return null;

	try {
		return computeOwed({
			seed: expenseId,
			amount: amount.amount,
			splitMode: draft.splitMode,
			paidFor
		});
	} catch (error) {
		if (error instanceof SplitError) return null;
		throw error;
	}
}

/**
 * The share each included participant gets when only the included set changes: BY_PERCENTAGE
 * rows are re-balanced to an exact 100 %, BY_SHARES rows get one share, BY_AMOUNT rows take
 * the even split of the amount, EVENLY rows need nothing.
 */
function reseed(draft: ExpenseDraft, expenseId: string, context: DraftContext): DraftRow[] {
	const included = draft.rows.filter((row) => row.included);
	let texts: Map<string, string> = new Map();

	if (draft.splitMode === 'BY_SHARES') {
		texts = new Map(
			included.map((row) => [row.participant, sharesText('BY_SHARES', 100, context)])
		);
	} else if (draft.splitMode === 'BY_PERCENTAGE' && included.length > 0) {
		const percentages = evenPercentages(included.length);
		texts = new Map(
			included.map((row, i) => [
				row.participant,
				sharesText('BY_PERCENTAGE', percentages[i], context)
			])
		);
	} else if (draft.splitMode === 'BY_AMOUNT') {
		const even = previewOwed({ ...draft, splitMode: 'EVENLY' }, expenseId, context);
		if (even) {
			texts = new Map(
				included.map((row) => [
					row.participant,
					sharesText('BY_AMOUNT', Math.abs(even.get(row.participant) ?? 0), context)
				])
			);
		}
	}
	return draft.rows.map((row) => ({
		...row,
		shares: row.included ? (texts.get(row.participant) ?? '') : ''
	}));
}

/** The "split evenly" helper of BY_PERCENTAGE (and a reset for the other modes): even shares for everyone included. */
export function splitEvenly(draft: ExpenseDraft, expenseId: string, context: DraftContext) {
	return { ...draft, rows: reseed(draft, expenseId, context) };
}

export function changeSplitMode(
	draft: ExpenseDraft,
	splitMode: SplitMode,
	expenseId: string,
	context: DraftContext
): ExpenseDraft {
	return splitEvenly({ ...draft, splitMode }, expenseId, context);
}

export function setIncluded(
	draft: ExpenseDraft,
	participant: string,
	included: boolean,
	expenseId: string,
	context: DraftContext
): ExpenseDraft {
	const rows = draft.rows.map((row) =>
		row.participant === participant ? { ...row, included } : row
	);
	const next = { ...draft, rows };
	return draft.splitMode === 'EVENLY' ? next : { ...next, rows: reseed(next, expenseId, context) };
}

export function setAllIncluded(
	draft: ExpenseDraft,
	included: boolean,
	expenseId: string,
	context: DraftContext
): ExpenseDraft {
	const next = { ...draft, rows: draft.rows.map((row) => ({ ...row, included })) };
	return draft.splitMode === 'EVENLY' ? next : { ...next, rows: reseed(next, expenseId, context) };
}

/** The participants and weights saved as the user's default for the group. */
export function splittingOptionsOf(values: {
	splitMode: SplitMode;
	paidFor: SplittingOptions['paidFor'];
}): SplittingOptions {
	return { splitMode: values.splitMode, paidFor: values.paidFor };
}

/**
 * How far the typed shares are from adding up, for BY_PERCENTAGE (against 100 %, in basis points)
 * and BY_AMOUNT (against the amount, in minor units); null for the modes that need no sum.
 * An empty or invalid share counts as 0, and `target` is null while the amount is not valid.
 */
export function splitTotals(
	draft: ExpenseDraft,
	context: DraftContext
): { sum: number; target: number | null } | null {
	if (draft.splitMode !== 'BY_PERCENTAGE' && draft.splitMode !== 'BY_AMOUNT') return null;
	let sum = 0;
	for (const row of draft.rows) {
		if (!row.included) continue;
		const shares = normalizeShare(draft.splitMode, row.shares, context);
		if (shares.ok) sum += shares.shares;
	}
	if (draft.splitMode === 'BY_PERCENTAGE') return { sum, target: PERCENT_TOTAL };
	const amount = parseMoneyInput(draft.amount, context.currency, {
		formatLocale: context.formatLocale
	});
	return { sum, target: amount.ok ? Math.abs(amount.amount) : null };
}
