import {
	CURRENCY_CODE_PATTERN,
	EVEN_SHARE,
	EXPENSE_DOCUMENTS_MAX,
	EXPENSE_NOTES_MAX,
	EXPENSE_PAID_FOR,
	EXPENSE_TITLE,
	isCalendarDate,
	MAX_AMOUNT_MINOR,
	PERCENT_TOTAL,
	RECORD_ID_MAX,
	textLength
} from '../rules.js';
import { nextRecurringDate } from '../groups/recurrence.js';
import { MAX_TOTAL_WEIGHT } from '../splits/index.js';
import { RECURRENCE_RULES, SPLIT_MODES, type RecurrenceRule, type SplitMode } from '../types.js';
import type { FieldErrors, Validated } from './group-input.js';

export const EXTERNAL_ID_MAX = 128;
export const EXTERNAL_SOURCE_MAX = 64;

export type ExpenseInput = {
	expenseDate: string;
	title: string;
	/** A category id, or '' for the default category. */
	category: string;
	amount: number;
	originalAmount: number | null;
	/** ISO code or ''. */
	originalCurrency: string;
	conversionRate: number | null;
	paidBy: string;
	/** Stored weights; EVENLY rows are always 100. */
	paidFor: { participant: string; shares: number }[];
	splitMode: SplitMode;
	isReimbursement: boolean;
	notes: string;
	/**
	 * `endDate` is the last day the series may make an occurrence on (bananasplit#164): null for
	 * never, absent to keep what the
	 * series has (an update) or never (a create).
	 */
	recurrence: { rule: Exclude<RecurrenceRule, 'NONE'>; endDate?: string | null } | null;
	documents: string[];
	externalId: string;
	externalSource: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** External keys are printable text: no control characters, line separators or lone newlines. */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
/**
 * One half of an external key as the API reads it: trimmed, case kept, printable. `error` is the
 * i18n key (`invalid` for a wrong type or a control character, `max<N>` for too long).
 */
export function parseExternalText(
	value: unknown,
	max: number
): { text: string; error: string | null } {
	if (value === undefined || value === null) return { text: '', error: null };
	if (typeof value !== 'string') return { text: '', error: 'invalid' };
	const text = value.trim();
	if (CONTROL_CHARACTERS.test(text)) return { text: '', error: 'invalid' };
	if (textLength(text) > max) return { text: '', error: `max${max}` };
	return { text, error: null };
}

/**
 * What is wrong with the last date of a series (bananasplit#164), or null: it must be a real date
 * and leave room for at least the occurrence after `expenseDate`. Shared with the form schema; the
 * result is the i18n key. A malformed `expenseDate` has its own error and no next occurrence.
 */
export function recurrenceEndError(
	endDate: string,
	rule: Exclude<RecurrenceRule, 'NONE'>,
	expenseDate: string
): string | null {
	if (!isCalendarDate(endDate)) return 'invalidDate';
	if (!isCalendarDate(expenseDate)) return null;
	const next = nextRecurringDate(rule, expenseDate);
	return next !== null && endDate < next ? 'endBeforeNext' : null;
}

const isRecordId = (value: string) => value.length >= 1 && value.length <= RECORD_ID_MAX;
const absent = (value: unknown) => value === undefined || value === null;

function amountError(amount: number): string | null {
	if (!Number.isSafeInteger(amount)) return 'invalidNumber';
	if (amount === 0) return 'amountNotZero';
	if (Math.abs(amount) > MAX_AMOUNT_MINOR) return 'amountTenMillion';
	return null;
}

/**
 * The server's copy of `expenseFormSchema` (#lib/schemas.ts) for the expense write routes, without
 * zod so it runs in the PocketBase hooks. The body is the schema's output shape: `amount`,
 * `originalAmount` and `paidFor[].shares` are integers (minor units / stored weights), never typed
 * text. Same limits, keys and paths; a parity test keeps them in step.
 *
 * Differences from the form schema, all outside what the form sends: optional fields also accept
 * null, a missing `expenseDate` is `today`, recurrence is `{ rule, endDate? }` or null rather than
 * `recurrenceRule`, and `externalId`/`externalSource` exist (bananasplit#64).
 *
 * zod skips the cross-field checks (sums, original amount) once a value has the wrong type or the
 * amount failed to parse; `aborted` tracks the same.
 */
export function validateExpenseInput(body: unknown, today: string): Validated<ExpenseInput> {
	if (!isObject(body)) return { value: null, errors: { '': 'invalid' } };
	const errors: FieldErrors = {};
	let aborted = false;
	const fail = (path: string, key: string) => {
		errors[path] ??= key;
	};
	const typeError = (path: string, key = 'invalid') => {
		fail(path, key);
		aborted = true;
	};

	let expenseDate = today;
	let dateValid = true;
	if (body.expenseDate !== undefined) {
		if (typeof body.expenseDate !== 'string') typeError('expenseDate');
		else if (!isCalendarDate(body.expenseDate)) {
			fail('expenseDate', 'invalidDate');
			dateValid = false;
		} else expenseDate = body.expenseDate;
	}

	let title = '';
	if (body.title === undefined) typeError('title', 'titleRequired');
	else if (typeof body.title !== 'string') typeError('title');
	else {
		title = body.title.trim();
		if (textLength(title) < EXPENSE_TITLE.min) fail('title', 'min2');
		else if (textLength(title) > EXPENSE_TITLE.max) fail('title', 'max200');
	}

	let category = '';
	if (!absent(body.category)) {
		if (typeof body.category !== 'string') typeError('category');
		else if (body.category !== '' && !isRecordId(body.category)) fail('category', 'invalid');
		else category = body.category;
	}

	let amount = 0;
	if (body.amount === undefined) typeError('amount', 'amountRequired');
	else if (typeof body.amount !== 'number') typeError('amount');
	else {
		const message = amountError(body.amount);
		if (message) typeError('amount', message);
		else amount = body.amount;
	}

	let originalAmount: number | null = null;
	if (!absent(body.originalAmount)) {
		if (typeof body.originalAmount !== 'number') typeError('originalAmount');
		else originalAmount = body.originalAmount;
	}

	let originalCurrency = '';
	if (!absent(body.originalCurrency) && body.originalCurrency !== '') {
		if (typeof body.originalCurrency !== 'string') typeError('originalCurrency');
		else if (!CURRENCY_CODE_PATTERN.test(body.originalCurrency)) {
			fail('originalCurrency', 'currencyCode');
		} else originalCurrency = body.originalCurrency;
	}

	let conversionRate: number | null = null;
	if (!absent(body.conversionRate)) {
		if (typeof body.conversionRate !== 'number') typeError('conversionRate');
		else if (!(body.conversionRate > 0)) fail('conversionRate', 'ratePositive');
		else conversionRate = body.conversionRate;
	}

	let paidBy = '';
	if (body.paidBy === undefined) typeError('paidBy', 'paidByRequired');
	else if (typeof body.paidBy !== 'string') typeError('paidBy');
	else if (body.paidBy === '') fail('paidBy', 'paidByRequired');
	else if (body.paidBy.length > RECORD_ID_MAX) fail('paidBy', 'invalid');
	else paidBy = body.paidBy;

	const rows: { participant: string; shares: number }[] = [];
	let rowsUsable = false;
	// zod checks an array's maximum length before its elements, and a too-long array aborts.
	if (!Array.isArray(body.paidFor)) typeError('paidFor');
	else if (body.paidFor.length > EXPENSE_PAID_FOR.max) typeError('paidFor', 'max100');
	else {
		const list: unknown[] = body.paidFor;
		let rowTypeError = false;
		list.forEach((item, i) => {
			if (!isObject(item)) {
				typeError(`paidFor.${i}`);
				rowTypeError = true;
				return;
			}
			if (typeof item.participant !== 'string') {
				typeError(`paidFor.${i}.participant`);
				rowTypeError = true;
			} else if (!isRecordId(item.participant)) fail(`paidFor.${i}.participant`, 'invalid');
			if (typeof item.shares !== 'number') {
				typeError(`paidFor.${i}.shares`);
				rowTypeError = true;
			}
			rows.push({ participant: String(item.participant), shares: item.shares as number });
		});
		if (list.length < EXPENSE_PAID_FOR.min) fail('paidFor', 'paidForMin1');
		if (!rowTypeError) {
			rowsUsable = true;
			const seen = new Set<string>();
			rows.forEach(({ participant }, i) => {
				if (seen.has(participant)) fail(`paidFor.${i}.participant`, 'duplicateParticipant');
				seen.add(participant);
			});
			rows.forEach(({ shares }, i) => {
				if (!Number.isSafeInteger(shares)) fail(`paidFor.${i}.shares`, 'invalidNumber');
				else if (shares <= 0) fail('paidFor', 'noZeroShares');
			});
		}
	}

	let splitMode: SplitMode = 'EVENLY';
	if (body.splitMode !== undefined) {
		if (!SPLIT_MODES.includes(body.splitMode as SplitMode)) typeError('splitMode');
		else splitMode = body.splitMode as SplitMode;
	}

	let isReimbursement = false;
	if (body.isReimbursement !== undefined) {
		if (typeof body.isReimbursement !== 'boolean') typeError('isReimbursement');
		else isReimbursement = body.isReimbursement;
	}

	const documents: string[] = [];
	if (body.documents !== undefined) {
		if (!Array.isArray(body.documents)) typeError('documents');
		else if (body.documents.length > EXPENSE_DOCUMENTS_MAX) typeError('documents', 'max100');
		else {
			(body.documents as unknown[]).forEach((id, i) => {
				if (typeof id !== 'string') typeError(`documents.${i}`);
				else if (!isRecordId(id)) fail(`documents.${i}`, 'invalid');
				else if (!documents.includes(id)) documents.push(id);
			});
		}
	}

	let notes = '';
	if (!absent(body.notes)) {
		if (typeof body.notes !== 'string') typeError('notes');
		else if (textLength(body.notes) > EXPENSE_NOTES_MAX) fail('notes', 'max5000');
		else notes = body.notes;
	}

	let recurrence: ExpenseInput['recurrence'] = null;
	if (!absent(body.recurrence)) {
		if (!isObject(body.recurrence)) typeError('recurrence');
		else {
			const rule = body.recurrence.rule as RecurrenceRule;
			const endDate = body.recurrence.endDate;
			if (!RECURRENCE_RULES.includes(rule)) typeError('recurrence.rule');
			else if (rule !== 'NONE') recurrence = { rule };
			if (endDate !== undefined && endDate !== null && typeof endDate !== 'string') {
				typeError('recurrence.endDate');
			} else if (recurrence && endDate !== undefined) recurrence.endDate = endDate;
		}
	}

	const externalText = (key: 'externalId' | 'externalSource', max: number) => {
		const parsed = parseExternalText(body[key], max);
		if (parsed.error === 'invalid') typeError(key);
		else if (parsed.error) fail(key, parsed.error);
		return parsed.text;
	};
	const externalId = externalText('externalId', EXTERNAL_ID_MAX);
	const externalSource = externalText('externalSource', EXTERNAL_SOURCE_MAX);

	if (!aborted && rowsUsable) {
		const weights = rows.map(({ shares }) =>
			splitMode === 'EVENLY' ? EVEN_SHARE : Number.isSafeInteger(shares) ? shares : 0
		);
		const sum = weights.reduce((acc, w) => acc + w, 0);
		if (splitMode === 'BY_AMOUNT' && sum !== Math.abs(amount)) fail('paidFor', 'amountSum');
		if (splitMode === 'BY_SHARES' && sum > MAX_TOTAL_WEIGHT) fail('paidFor', 'sharesTooLarge');
		if (splitMode === 'BY_PERCENTAGE' && sum !== PERCENT_TOTAL) fail('paidFor', 'percentageSum');
	}
	if (!aborted && recurrence?.endDate) {
		// With the date rejected, `expenseDate` is today's stand-in, not a start to count from.
		const message = recurrenceEndError(
			recurrence.endDate,
			recurrence.rule,
			dateValid ? expenseDate : ''
		);
		if (message) fail('recurrence.endDate', message);
	}
	if (!aborted && originalAmount !== null) {
		const message = amountError(originalAmount);
		if (message) fail('originalAmount', message);
	}
	const hasOriginalAmount = !absent(body.originalAmount);
	const hasOriginalCurrency = !absent(body.originalCurrency) && body.originalCurrency !== '';
	const hasRate = !absent(body.conversionRate);
	if (!aborted && (hasOriginalAmount || hasOriginalCurrency || hasRate)) {
		if (!hasOriginalAmount) fail('originalAmount', 'originalAmountRequired');
		if (!hasOriginalCurrency) fail('originalCurrency', 'originalCurrencyRequired');
		if (!hasRate) fail('conversionRate', 'conversionRateRequired');
	}

	if (Object.keys(errors).length) return { value: null, errors };
	return {
		value: {
			expenseDate,
			title,
			category,
			amount,
			originalAmount,
			originalCurrency,
			conversionRate,
			paidBy,
			paidFor: rows.map(({ participant, shares }) => ({
				participant,
				shares: splitMode === 'EVENLY' ? EVEN_SHARE : shares
			})),
			splitMode,
			isReimbursement,
			notes,
			recurrence,
			documents,
			externalId,
			externalSource
		},
		errors: null
	};
}
