import { MAX_AMOUNT_MINOR } from '../rules.js';

/** What the server read from a receipt (bananasplit#43). */
export type Receipt = {
	/** Minor units of the group's currency. */
	amount: number;
	/** A category record id, `''` for none. */
	categoryId: string;
	/** `YYYY-MM-DD`, `''` when the receipt had no readable date. */
	date: string;
	title: string;
};

export type ReceiptDraftInput = Receipt & { documentId: string };

const DOCUMENT_ID = /^[a-z0-9]{15}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_TITLE = 200;

/** The create-form URL query that carries a receipt reading, so a reload keeps the prefill. */
export function receiptQuery(input: ReceiptDraftInput): string {
	const params = new URLSearchParams({ receipt: input.documentId, amount: String(input.amount) });
	if (input.title) params.set('title', input.title);
	if (input.date) params.set('date', input.date);
	if (input.categoryId) params.set('category', input.categoryId);
	return params.toString();
}

/**
 * The receipt a create-form URL asks for, or null when it names no picture or carries an amount
 * that is not a positive whole number. Everything else is checked rather than trusted: a date
 * that is not a date, or a category the app does not have, is left empty.
 */
export function receiptFromQuery(
	params: Pick<URLSearchParams, 'get'>,
	categoryIds: ReadonlySet<string>
): ReceiptDraftInput | null {
	const documentId = params.get('receipt') ?? '';
	const rawAmount = params.get('amount');
	if (!DOCUMENT_ID.test(documentId) || rawAmount === null || !/^\d+$/.test(rawAmount)) return null;
	const amount = Number(rawAmount);
	if (!Number.isSafeInteger(amount) || amount <= 0 || amount > MAX_AMOUNT_MINOR) return null;

	const date = params.get('date') ?? '';
	const category = params.get('category') ?? '';
	return {
		documentId,
		amount,
		title: (params.get('title') ?? '').slice(0, MAX_TITLE),
		date: DATE.test(date) && !Number.isNaN(Date.parse(date)) ? date : '',
		categoryId: categoryIds.has(category) ? category : ''
	};
}
