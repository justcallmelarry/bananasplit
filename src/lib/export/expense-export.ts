import { getCurrency, getCurrencyFromGroup } from '../currency.js';
import type {
	ActivityRow,
	CategoryRow,
	ExpenseRow,
	GroupRow,
	ParticipantRow,
	SeriesRow
} from '../db/types.js';
import { formatAmountAsDecimal } from '../money.js';
import { numeric, serializeCsv, type CsvCell } from './csv.js';

export const EXPORT_FORMAT = 'bananasplit-export';
export const EXPORT_VERSION = 1;

export type ExportData = {
	group: GroupRow;
	participants: readonly ParticipantRow[];
	categories: readonly CategoryRow[];
	expenses: readonly ExpenseRow[];
	series: readonly SeriesRow[];
	activities: readonly ActivityRow[];
};

const COLUMNS = [
	'number',
	'date',
	'title',
	'category_group',
	'category',
	'amount',
	'currency',
	'original_amount',
	'original_currency',
	'conversion_rate',
	'paid_by',
	'reimbursement',
	'split_mode',
	'recurrence',
	'series_id',
	'series_status',
	'notes',
	'external_source',
	'external_id',
	'id'
] as const;

/** Header of a participant's column: what they owe for the expense, in the group currency. */
export const owedColumn = (name: string) => `owed: ${name}`;

const hasOriginal = (expense: ExpenseRow) =>
	expense.original_currency !== '' && expense.original_amount !== 0;

/**
 * One row per expense, newest first as on screen. Each participant has a column holding the
 * stored owed amount of the expense (empty when they are not part of it), so the columns of a row
 * add up to its amount.
 */
export function buildCsv(data: ExportData): string {
	const currency = getCurrencyFromGroup(data.group);
	const decimal = (amount: number) => numeric(formatAmountAsDecimal(amount, currency));
	const names = new Map(data.participants.map((p) => [p.id, p.name]));
	const categories = new Map(data.categories.map((c) => [c.id, c]));
	const series = new Map(data.series.map((s) => [s.id, s]));

	const header: CsvCell[] = [...COLUMNS, ...data.participants.map((p) => owedColumn(p.name))];
	const rows = data.expenses.map((expense): CsvCell[] => {
		const category = categories.get(expense.category);
		const original = hasOriginal(expense);
		const owed = new Map(expense.paid_for.map((row) => [row.participant, row.amount]));
		return [
			expense.number ? numeric(String(expense.number)) : null,
			expense.expense_date,
			expense.title,
			category?.grouping ?? '',
			category?.name ?? '',
			decimal(expense.amount),
			data.group.currency_code || data.group.currency,
			original
				? numeric(
						formatAmountAsDecimal(expense.original_amount, getCurrency(expense.original_currency))
					)
				: null,
			original ? expense.original_currency : null,
			original ? numeric(String(expense.conversion_rate)) : null,
			names.get(expense.paid_by) ?? '',
			expense.is_reimbursement ? 'true' : 'false',
			expense.split_mode,
			expense.recurrence_rule,
			expense.series || null,
			series.get(expense.series)?.status ?? null,
			expense.notes,
			expense.external_source,
			expense.external_id,
			expense.id,
			...data.participants.map((p) => (owed.has(p.id) ? decimal(owed.get(p.id)!) : null))
		];
	});
	return serializeCsv([header, ...rows]);
}

/**
 * Everything the group shows, in minor units, so nothing is rounded. `activities` are the entries
 * this device holds: the newest ones, and older ones only when they were opened.
 */
export function buildJson(data: ExportData, exportedAt: string): string {
	const currency = getCurrencyFromGroup(data.group);
	const categories = new Map(data.categories.map((c) => [c.id, c]));
	return `${JSON.stringify(
		{
			format: EXPORT_FORMAT,
			version: EXPORT_VERSION,
			exportedAt,
			group: {
				id: data.group.id,
				name: data.group.name,
				information: data.group.information,
				currency: data.group.currency,
				currencyCode: data.group.currency_code,
				currencyDecimalDigits: currency.decimal_digits
			},
			participants: data.participants.map((p) => ({ id: p.id, name: p.name })),
			expenses: data.expenses.map((expense) => {
				const category = categories.get(expense.category);
				return {
					id: expense.id,
					number: expense.number || null,
					createdAt: expense.created,
					expenseDate: expense.expense_date,
					title: expense.title,
					category: category
						? { key: category.key, grouping: category.grouping, name: category.name }
						: null,
					amount: expense.amount,
					originalAmount: hasOriginal(expense) ? expense.original_amount : null,
					originalCurrency: hasOriginal(expense) ? expense.original_currency : null,
					conversionRate: hasOriginal(expense) ? expense.conversion_rate : null,
					paidById: expense.paid_by,
					paidFor: expense.paid_for.map((row) => ({
						participantId: row.participant,
						shares: row.shares,
						amount: row.amount
					})),
					isReimbursement: expense.is_reimbursement,
					splitMode: expense.split_mode,
					recurrenceRule: expense.recurrence_rule,
					seriesId: expense.series || null,
					notes: expense.notes,
					externalSource: expense.external_source,
					externalId: expense.external_id
				};
			}),
			recurringSeries: data.series.map((s) => ({
				id: s.id,
				rule: s.rule,
				status: s.status,
				nextDate: s.next_date || null,
				anchorDay: s.anchor_day || null,
				lastExpenseId: s.last_expense || null,
				occurrences: s.occurrences,
				endedAt: s.ended_at || null
			})),
			activities: data.activities.map((a) => ({
				id: a.id,
				time: a.time,
				type: a.activity_type,
				participantId: a.participant || null,
				expenseId: a.expense || null,
				expenseNumber: a.expense_number || null,
				seriesId: a.series || null,
				data: a.data
			}))
		},
		null,
		2
	)}\n`;
}
