import { getCurrency, type Currency } from '../currency.js';
import { convertMinorToGroup, convertMinorToOriginal } from '../currency-conversion.js';
import { formatDecimalInput, formatRateInput, parseMoneyInput, parseRateInput } from '../money.js';
import { normalizeShare } from '../shares.js';
import type { ExpenseFormInput, SplittingOptions } from '../schemas.js';
import { EVEN_SHARE, PERCENT_TOTAL, SHARE_SCALE_DIGITS } from '../rules.js';
import { computeOwed, evenPercentages, SplitError } from '../splits/index.js';
import type { ExpenseRow, SeriesRow } from '../db/types.js';
import type { RecurrenceRule, SplitMode } from '../types.js';

export type DraftContext = { currency: Currency; formatLocale?: string };

/** One participant's line in the split: whether they are in it and what they typed as a share. */
export type DraftRow = { participant: string; included: boolean; shares: string };

/**
 * What the form edits, as the text the user sees. Everything the form has no field for yet
 * (documents) rides along in `carried`, so saving an edit does not drop it.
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
	/** The last day the series may make an occurrence on (bananasplit#164), as typed; '' for never. */
	recurrenceEndDate: string;
	saveDefaultSplittingOptions: boolean;
	foreign: ForeignDraft;
	carried: { documents: string[] };
};

/**
 * The expense in another currency (bananasplit#40), all as typed text. `currency` is an ISO code,
 * or empty for an expense in the group currency. `rate` is group currency per 1 of `currency`.
 * Of `ExpenseDraft.amount` and `amount` here, the one the user does not type follows from the
 * other and the rate (`convertedForeign`).
 */
export type ForeignDraft = { currency: string; amount: string; rate: string };

const NO_FOREIGN: ForeignDraft = { currency: '', amount: '', rate: '' };
const NO_CARRIED: ExpenseDraft['carried'] = { documents: [] };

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
		recurrenceEndDate: '',
		saveDefaultSplittingOptions: false,
		foreign: { ...NO_FOREIGN },
		carried: { ...NO_CARRIED, documents: [] }
	};
}

/**
 * The blank form with what a receipt reading says: title, amount, date and category, and the
 * receipt picture attached. The user checks it and saves; nothing is saved by reading.
 */
export function receiptDraft(
	input: Parameters<typeof newDraft>[0] & {
		receipt: {
			amount: number;
			categoryId: string;
			date: string;
			title: string;
			documentId: string;
		};
	}
): ExpenseDraft {
	const { receipt, context } = input;
	const draft = newDraft(input);
	return {
		...draft,
		title: receipt.title,
		category: receipt.categoryId,
		expenseDate: receipt.date || draft.expenseDate,
		amount: formatDecimalInput(receipt.amount, context.currency.decimal_digits, {
			formatLocale: context.formatLocale
		}),
		carried: { documents: [receipt.documentId] }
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
		recurrenceEndDate: '',
		saveDefaultSplittingOptions: false,
		foreign: { ...NO_FOREIGN },
		carried: { ...NO_CARRIED, documents: [] }
	};
}

/**
 * The form for an existing expense. A duplicate is a new expense on `today`: its documents and
 * external reference stay with the original, it does not repeat (that would start a second
 * series), and the rate is left empty so the form looks it up for the new date.
 */
export function draftFromExpense(
	expense: ExpenseRow,
	participants: readonly { id: string }[],
	context: DraftContext,
	options: {
		documents?: readonly string[];
		duplicate?: { today: string };
		/** The expense's series: its end shows only on the latest occurrence of a running one. */
		series?: SeriesRow;
	} = {}
): ExpenseDraft {
	const { currency, formatLocale } = context;
	const { duplicate } = options;
	const foreign = foreignFromExpense(expense, formatLocale);
	return {
		expenseDate: duplicate ? duplicate.today : expense.expense_date,
		title: expense.title,
		category: expense.category,
		amount: formatDecimalInput(expense.amount, currency.decimal_digits, { formatLocale }),
		paidBy: participants.some((p) => p.id === expense.paid_by) ? expense.paid_by : '',
		splitMode: expense.split_mode,
		rows: rowsFor(participants, expense.paid_for, expense.split_mode, context),
		isReimbursement: expense.is_reimbursement,
		notes: expense.notes,
		recurrenceRule: duplicate ? 'NONE' : expense.recurrence_rule,
		recurrenceEndDate: duplicate ? '' : endDateOf(expense, options.series),
		saveDefaultSplittingOptions: false,
		foreign: duplicate ? { ...foreign, rate: '' } : foreign,
		carried: { documents: duplicate ? [] : [...(options.documents ?? [])] }
	};
}

function endDateOf(expense: ExpenseRow, series: SeriesRow | undefined): string {
	if (!series || series.status === 'ended' || series.last_expense !== expense.id) return '';
	return series.end_date ?? '';
}

function foreignFromExpense(expense: ExpenseRow, formatLocale: string | undefined): ForeignDraft {
	if (!expense.original_currency) return { ...NO_FOREIGN };
	return {
		currency: expense.original_currency,
		amount:
			expense.original_amount === 0
				? ''
				: formatDecimalInput(
						expense.original_amount,
						getCurrency(expense.original_currency).decimal_digits,
						{ formatLocale }
					),
		rate:
			expense.conversion_rate === 0 ? '' : formatRateInput(expense.conversion_rate, formatLocale)
	};
}

/**
 * What the typed side of a foreign expense gives for the other: the group amount for an expense
 * (typed in the other currency), the amount to transfer for a reimbursement (the group amount is
 * fixed). Text in the field's own format; empty while the inputs are not a usable amount and rate.
 */
export function convertedForeign(draft: ExpenseDraft, context: DraftContext): string {
	const { foreign } = draft;
	if (!foreign.currency) return '';
	const other = getCurrency(foreign.currency);
	const { currency, formatLocale } = context;
	const rate = parseRateInput(foreign.rate, formatLocale);
	if (!rate.ok || !(rate.rate > 0)) return '';

	if (draft.isReimbursement) {
		const group = parseMoneyInput(draft.amount, currency, { formatLocale });
		if (!group.ok) return '';
		const converted = convertMinorToOriginal(group.amount, rate.rate, other, currency);
		return converted === null
			? ''
			: formatDecimalInput(converted, other.decimal_digits, { formatLocale });
	}
	const typed = parseMoneyInput(foreign.amount, other, { formatLocale });
	if (!typed.ok) return '';
	const converted = convertMinorToGroup(typed.amount, rate.rate, other, currency);
	return converted === null
		? ''
		: formatDecimalInput(converted, currency.decimal_digits, { formatLocale });
}

/**
 * The typed amount as text for `to`, so the one amount field keeps the number when its currency
 * changes. Text that does not parse, or has more decimals than `to` allows, is kept as it is so
 * the field's own error explains it.
 */
export function carryAmount(
	text: string,
	from: Currency,
	to: Currency,
	formatLocale?: string
): string {
	const parsed = parseMoneyInput(text, from, { formatLocale });
	if (!parsed.ok) return text;
	const shift = to.decimal_digits - from.decimal_digits;
	const scaled = shift >= 0 ? parsed.amount * 10 ** shift : parsed.amount / 10 ** -shift;
	if (!Number.isSafeInteger(scaled)) return text;
	return formatDecimalInput(scaled, to.decimal_digits, { formatLocale });
}

/** The draft as the schema's input; the schema parses the text, so nothing is parsed twice. */
export function draftInput(draft: ExpenseDraft): ExpenseFormInput {
	const { carried } = draft;
	return {
		expenseDate: draft.expenseDate,
		title: draft.title,
		category: draft.category,
		amount: draft.amount,
		originalAmount: draft.foreign.amount,
		originalCurrency: draft.foreign.currency,
		conversionRate: draft.foreign.rate,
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
		recurrenceRule: draft.recurrenceRule,
		recurrenceEndDate: draft.recurrenceEndDate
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

/**
 * An expense typed in another currency gets its group amount from the amount and the rate, so an
 * "enter an amount" error on that disabled field is really about what it is calculated from.
 */
export function withForeignCauses(
	draft: ExpenseDraft,
	errors: Record<string, string>
): Record<string, string> {
	if (!draft.foreign.currency || draft.isReimbursement || !errors.amount) return errors;
	const causes: Record<string, string> = {};
	if (draft.foreign.amount.trim() === '') causes.originalAmount = 'originalAmountRequired';
	if (draft.foreign.rate.trim() === '') causes.conversionRate = 'conversionRateRequired';
	if (Object.keys(causes).length === 0) return errors;
	const { amount: _amount, ...rest } = errors;
	return { ...causes, ...rest };
}
