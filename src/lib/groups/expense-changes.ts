import { getCurrency, type Currency } from '../currency.js';
import { formatLongDate, type DateFormat } from '../format.js';
import { m } from '../i18n/index.svelte.js';
import { formatMoney, formatRateInput, type MoneyFormatOptions } from '../money.js';
import type { RecurrenceRule, SplitMode } from '../types.js';
import { categoryLabel } from './category-names.js';

/** A person with the name they had then; `buildActivityEntries` puts in the live name while they exist. */
export type ChangedPerson = { id: string; name: string };
type Original = { amount: number; currency: string } | null;

/** What an expense edit changed (bananasplit#174), as `hooks/lib/expense-changes.js` writes it. */
export type ExpenseChange =
	| { field: 'title'; from: string; to: string }
	| { field: 'expenseDate'; from: string; to: string }
	| { field: 'amount'; from: number; to: number }
	| { field: 'original'; from: Original; to: Original }
	| { field: 'conversionRate'; from: number | null; to: number | null }
	| {
			field: 'category';
			from: { key: string; name: string } | null;
			to: { key: string; name: string } | null;
	  }
	| { field: 'paidBy'; from: ChangedPerson; to: ChangedPerson }
	| { field: 'isReimbursement'; from: boolean; to: boolean }
	| { field: 'splitMode'; from: SplitMode; to: SplitMode }
	| {
			field: 'paidFor';
			added: (ChangedPerson & { amount: number })[];
			removed: (ChangedPerson & { amount: number })[];
			changed: (ChangedPerson & { from: number; to: number })[];
	  }
	| { field: 'recurrence'; from: RecurrenceRule; to: RecurrenceRule }
	| { field: 'notes' }
	| { field: 'documents'; added: number; removed: number };

/** The changes with each person's current name where they still exist. */
export function withLiveNames(
	changes: readonly ExpenseChange[],
	names: ReadonlyMap<string, string>
): ExpenseChange[] {
	const live = <T extends ChangedPerson>(p: T): T => ({ ...p, name: names.get(p.id) ?? p.name });
	return changes.map((c) =>
		c.field === 'paidBy'
			? { ...c, from: live(c.from), to: live(c.to) }
			: c.field === 'paidFor'
				? {
						...c,
						added: c.added.map(live),
						removed: c.removed.map(live),
						changed: c.changed.map(live)
					}
				: c
	);
}

export type ChangeContext = {
	/** The group's currency, for the amount and the split. */
	currency: Currency;
	dateFormat: DateFormat;
	money: MoneyFormatOptions;
};

/** One line per change, in the reader's language, date format and currency display. */
export function changeLines(changes: readonly ExpenseChange[], ctx: ChangeContext): string[] {
	const money = (amount: number, currency = ctx.currency) =>
		formatMoney(amount, currency, ctx.money);
	const name = (p: ChangedPerson) => p.name || m('ActivityPage.someone');
	const none = () => m('ExpenseChanges.none');
	const change = (key: Parameters<typeof m>[0], from: string, to: string) => m(key, { from, to });
	const rule = (value: RecurrenceRule) => m(`ExpenseForm.rules.${value}`);

	const lines: string[] = [];
	for (const c of changes) {
		switch (c.field) {
			case 'title':
				lines.push(change('ExpenseChanges.title', c.from, c.to));
				break;
			case 'expenseDate':
				lines.push(
					change(
						'ExpenseChanges.date',
						formatLongDate(c.from, ctx.dateFormat),
						formatLongDate(c.to, ctx.dateFormat)
					)
				);
				break;
			case 'amount':
				lines.push(change('ExpenseChanges.amount', money(c.from), money(c.to)));
				break;
			case 'original': {
				const text = (o: Original) => (o ? money(o.amount, getCurrency(o.currency)) : none());
				lines.push(change('ExpenseChanges.original', text(c.from), text(c.to)));
				break;
			}
			case 'conversionRate': {
				const text = (r: number | null) =>
					r === null ? none() : formatRateInput(r, ctx.dateFormat.formatLocale);
				lines.push(change('ExpenseChanges.rate', text(c.from), text(c.to)));
				break;
			}
			case 'category': {
				const text = (cat: { key: string; name: string } | null) =>
					cat ? categoryLabel(cat.key, cat.name) : none();
				lines.push(change('ExpenseChanges.category', text(c.from), text(c.to)));
				break;
			}
			case 'paidBy':
				lines.push(change('ExpenseChanges.paidBy', name(c.from), name(c.to)));
				break;
			case 'isReimbursement':
				lines.push(m(c.to ? 'ExpenseChanges.reimbursementOn' : 'ExpenseChanges.reimbursementOff'));
				break;
			case 'splitMode':
				lines.push(
					change(
						'ExpenseChanges.splitMode',
						m(`SplitEditor.modes.${c.from}`),
						m(`SplitEditor.modes.${c.to}`)
					)
				);
				break;
			case 'paidFor':
				for (const p of c.added) {
					lines.push(m('ExpenseChanges.added', { name: name(p), amount: money(p.amount) }));
				}
				for (const p of c.removed) {
					lines.push(m('ExpenseChanges.removed', { name: name(p) }));
				}
				for (const p of c.changed) {
					lines.push(
						m('ExpenseChanges.owes', { name: name(p), from: money(p.from), to: money(p.to) })
					);
				}
				break;
			case 'recurrence':
				lines.push(change('ExpenseChanges.recurrence', rule(c.from), rule(c.to)));
				break;
			case 'notes':
				lines.push(m('ExpenseChanges.notes'));
				break;
			case 'documents':
				if (c.added) lines.push(m('ExpenseChanges.documentsAdded', { count: c.added }));
				if (c.removed) lines.push(m('ExpenseChanges.documentsRemoved', { count: c.removed }));
				break;
		}
	}
	return lines;
}
