import { MAX_AMOUNT_MINOR } from '../rules.js';
import { spliitShares } from '../splits/spliit/compat.js';

/**
 * Reading a Spliit JSON export (bananasplit#45), shared by the import preview in the browser and
 * the import route in the hooks. Spliit's `/groups/{id}/expenses/export/json` answers with the
 * group's own fields and `participants`, `expenses` and `activities` next to them.
 */

export const SPLIIT_SOURCE = 'spliit';
export const MAX_IMPORT_EXPENSES = 10_000;

export type SpliitExpense = {
	/** Position in the export's `expenses`, for reporting. */
	index: number;
	id: string;
	/** `YYYY-MM-DD`; empty when the export has no usable date. */
	expenseDate: string;
	title: string;
	categoryGrouping: string;
	categoryName: string;
	amount: number;
	originalAmount: number | null;
	originalCurrency: string;
	conversionRate: number | null;
	paidById: string;
	paidFor: { participantId: string; shares: number }[];
	isReimbursement: boolean;
	splitMode: string;
	recurrenceRule: string;
	notes: string;
};

export type SpliitExport = {
	name: string;
	information: string;
	currency: string;
	currencyCode: string;
	participants: { id: string; name: string }[];
	expenses: SpliitExpense[];
	/** Entries of Spliit's log, which are not imported. */
	activities: number;
};

export type RowProblem = {
	/** Position in the export's `expenses`. */
	index: number;
	id: string;
	title: string;
	errors: Record<string, string>;
};

export type ParsedExport =
	| { ok: true; data: SpliitExport; rejected: RowProblem[] }
	| { ok: false; error: 'notAnExport' | 'noParticipants' | 'tooManyExpenses' };

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

function numberOrNull(value: unknown): number | null | undefined {
	if (value === undefined || value === null || value === '') return null;
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) return Number(value);
	return undefined;
}

/** One expense of the export, or the reasons it cannot be read at all. */
function parseExpense(raw: unknown, index: number): SpliitExpense | RowProblem {
	const row = isObject(raw) ? raw : {};
	const errors: Record<string, string> = {};
	const id = text(row.id);
	if (id === '') errors.id = 'invalid';

	const date = text(row.expenseDate).slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.expenseDate = 'invalidDate';

	if (typeof row.amount !== 'number' || !Number.isSafeInteger(row.amount))
		errors.amount = 'invalid';

	const originalAmount = numberOrNull(row.originalAmount);
	if (originalAmount === undefined) errors.originalAmount = 'invalid';
	const conversionRate = numberOrNull(row.conversionRate);
	if (conversionRate === undefined) errors.conversionRate = 'invalid';

	const paidById = text(row.paidById);
	if (paidById === '') errors.paidBy = 'invalid';

	const paidFor: SpliitExpense['paidFor'] = [];
	if (!Array.isArray(row.paidFor)) errors.paidFor = 'invalid';
	else {
		for (const entry of row.paidFor) {
			const item = isObject(entry) ? entry : {};
			if (typeof item.participantId !== 'string' || !Number.isSafeInteger(item.shares)) {
				errors.paidFor = 'invalid';
				break;
			}
			paidFor.push({ participantId: item.participantId, shares: item.shares as number });
		}
	}

	if (typeof row.splitMode !== 'string') errors.splitMode = 'invalid';

	if (Object.keys(errors).length) return { index, id, title: text(row.title), errors };

	const category = isObject(row.category) ? row.category : {};
	return {
		index,
		id,
		expenseDate: date,
		title: text(row.title),
		categoryGrouping: text(category.grouping),
		categoryName: text(category.name),
		amount: row.amount as number,
		originalAmount: originalAmount ?? null,
		originalCurrency: text(row.originalCurrency),
		conversionRate: conversionRate ?? null,
		paidById,
		paidFor,
		isReimbursement: row.isReimbursement === true,
		splitMode: row.splitMode as string,
		recurrenceRule: text(row.recurrenceRule) || 'NONE',
		notes: text(row.notes)
	};
}

/**
 * Reads what the export holds. Anything that is not an export at all is an `error`; single
 * expenses that cannot be read come back as `rejected` and are left out of `data.expenses`.
 */
export function parseSpliitExport(raw: unknown): ParsedExport {
	if (
		!isObject(raw) ||
		typeof raw.name !== 'string' ||
		typeof raw.currency !== 'string' ||
		!Array.isArray(raw.participants) ||
		!Array.isArray(raw.expenses)
	) {
		return { ok: false, error: 'notAnExport' };
	}
	if (raw.expenses.length > MAX_IMPORT_EXPENSES) return { ok: false, error: 'tooManyExpenses' };

	const participants: SpliitExport['participants'] = [];
	for (const entry of raw.participants) {
		if (!isObject(entry) || typeof entry.id !== 'string' || typeof entry.name !== 'string') {
			return { ok: false, error: 'notAnExport' };
		}
		participants.push({ id: entry.id, name: entry.name });
	}
	if (participants.length === 0) return { ok: false, error: 'noParticipants' };

	const expenses: SpliitExpense[] = [];
	const rejected: RowProblem[] = [];
	raw.expenses.forEach((entry, index) => {
		const parsed = parseExpense(entry, index);
		if ('errors' in parsed) rejected.push(parsed);
		else expenses.push(parsed);
	});

	return {
		ok: true,
		data: {
			name: raw.name,
			information: text(raw.information),
			currency: raw.currency,
			currencyCode: text(raw.currencyCode),
			participants,
			expenses,
			activities: Array.isArray(raw.activities) ? raw.activities.length : 0
		},
		rejected
	};
}

export type ExportSummary = {
	expenses: number;
	firstDate: string;
	lastDate: string;
	/** Expenses that repeat in Spliit; here they come as plain history. */
	recurring: number;
};

export function summarize(data: SpliitExport): ExportSummary {
	const dates = data.expenses.map((e) => e.expenseDate).sort();
	return {
		expenses: data.expenses.length,
		firstDate: dates[0] ?? '',
		lastDate: dates.at(-1) ?? '',
		recurring: data.expenses.filter((e) => e.recurrenceRule !== 'NONE').length
	};
}

/** `grouping` and `name` the way a category is looked up: case and surrounding space ignored. */
export const categoryLookupKey = (grouping: string, name: string) =>
	`${grouping.trim().toLowerCase()}\u0000${name.trim().toLowerCase()}`;

export type ImportDirectory = {
	/** Spliit participant id to the id of the participant here. */
	participants: ReadonlyMap<string, string>;
	/** `categoryLookupKey` to category id. */
	categories: ReadonlyMap<string, string>;
};

/**
 * The expense as the write routes' payload. The category is looked up by grouping and name and
 * is left empty (the default category) when nothing matches; recurrence is dropped, so every
 * expense is plain history. EVENLY rows get the stored weight 100 whatever Spliit kept.
 */
export function expenseBody(expense: SpliitExpense, directory: ImportDirectory) {
	const category = directory.categories.get(
		categoryLookupKey(expense.categoryGrouping, expense.categoryName)
	);
	const unknown = new Set<string>();
	const paidFor = expense.paidFor.map((entry) => {
		const participant = directory.participants.get(entry.participantId);
		if (participant === undefined) unknown.add(entry.participantId);
		return {
			participant: participant ?? '',
			shares: expense.splitMode === 'EVENLY' ? 100 : entry.shares
		};
	});
	const paidBy = directory.participants.get(expense.paidById);
	return {
		body: {
			expenseDate: expense.expenseDate,
			title: expense.title,
			category: category ?? '',
			amount: expense.amount,
			originalAmount: expense.originalAmount,
			originalCurrency: expense.originalCurrency,
			conversionRate: expense.conversionRate,
			paidBy: paidBy ?? '',
			paidFor,
			splitMode: expense.splitMode,
			isReimbursement: expense.isReimbursement,
			notes: expense.notes,
			externalId: expense.id,
			externalSource: SPLIIT_SOURCE
		},
		unknownParticipants: paidBy === undefined || unknown.size > 0
	};
}

/**
 * What each participant owes, as Spliit computed it from the original ids, keyed by the ids here.
 * Null when that does not add up to the amount exactly (floating point can fail for huge
 * amounts), so the caller falls back to the engine rather than store a split that leaks.
 */
export function spliitOwed(
	expense: SpliitExpense,
	participants: ReadonlyMap<string, string>
): Map<string, number> | null {
	const shares = spliitShares({
		id: expense.id,
		amount: expense.amount,
		splitMode: expense.splitMode as 'EVENLY' | 'BY_SHARES' | 'BY_PERCENTAGE' | 'BY_AMOUNT',
		paidFor: expense.paidFor
	});
	const owed = new Map<string, number>();
	let total = 0;
	for (const [spliitId, amount] of shares) {
		const ours = participants.get(spliitId);
		if (
			ours === undefined ||
			!Number.isSafeInteger(amount) ||
			Math.abs(amount) > MAX_AMOUNT_MINOR
		) {
			return null;
		}
		owed.set(ours, amount === 0 ? 0 : amount);
		total += amount;
	}
	return total === expense.amount && owed.size === expense.paidFor.length ? owed : null;
}
