import type { DocumentRow, ExpenseRow } from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import { computeOwed } from '../splits/index.js';
import { dbStamp } from '../groups/deleted-expenses.js';
import type { OpConflict, OpFailure, OpStatus, OpType, OutboxOp } from './types.js';

const stamp = dbStamp;

/**
 * The expense as the server will store it, from what the form produced: the owed amounts come
 * from the same split engine seeded with the same id, so balances are right before the server has
 * heard of the change. `base` is the row being edited; what only the server knows (revision,
 * series, external reference) is kept from it.
 */
export function buildExpenseRow(input: {
	id: string;
	group: string;
	values: ExpenseFormValues;
	userId: string;
	at: number;
	base?: ExpenseRow;
}): ExpenseRow {
	const { id, group, values, userId, at, base } = input;
	const when = stamp(at);

	let owed: Map<string, number> | null = null;
	try {
		owed = computeOwed({
			seed: id,
			amount: values.amount,
			splitMode: values.splitMode,
			paidFor: values.paidFor
		});
	} catch {
		// The form checked the split already; the server has the last word if it disagrees.
	}

	return {
		id,
		group,
		expense_date: values.expenseDate,
		title: values.title,
		number: base?.number ?? 0,
		category: values.category ?? '',
		amount: values.amount,
		original_amount: values.originalAmount ?? 0,
		original_currency: values.originalCurrency,
		conversion_rate: values.conversionRate ?? 0,
		paid_by: values.paidBy,
		is_reimbursement: values.isReimbursement,
		split_mode: values.splitMode,
		notes: values.notes ?? '',
		recurrence_rule: values.recurrenceRule,
		series: base?.series ?? '',
		created_by: base?.created_by ?? userId,
		rev: base?.rev ?? 0,
		external_source: base?.external_source ?? '',
		external_id: base?.external_id ?? '',
		deleted_at: '',
		purge_at: '',
		created: base?.created ?? when,
		updated: when,
		paid_for: values.paidFor.map(({ participant, shares }) => ({
			participant,
			shares,
			amount: owed?.get(participant) ?? 0
		}))
	};
}

/**
 * The mirror's documents with the queued changes applied: an expense with a create or edit waiting
 * has the documents that change lists. One the mirror has never seen (uploaded just now, the
 * server not yet heard) is a row with no `file`, so the expense keeps it when it is edited again.
 */
export function overlayDocuments(
	mirrored: readonly DocumentRow[],
	ops: readonly OutboxOp[]
): DocumentRow[] {
	const byId = new Map(mirrored.map((row) => [row.id, row]));
	const attached = new Map<string, DocumentRow[]>();
	for (const row of mirrored)
		attached.set(row.expense, [...(attached.get(row.expense) ?? []), row]);

	for (const op of [...ops].sort((a, b) => (a.seq as number) - (b.seq as number))) {
		// A deleted expense keeps its documents until it is purged (bananasplit#177).
		if (op.payload) {
			attached.set(
				op.expense,
				op.payload.documents.map(
					(id) =>
						({
							...(byId.get(id) ?? {
								id,
								group: op.group,
								file: '',
								width: 0,
								height: 0,
								created: '',
								updated: ''
							}),
							expense: op.expense
						}) satisfies DocumentRow
				)
			);
		}
	}
	return [...attached.values()].flat();
}

/** What the UI needs to know about an expense with a change waiting. */
export type PendingMark = {
	opId: string;
	type: OpType;
	status: OpStatus;
	failure: OpFailure | null;
	conflict: OpConflict | null;
	error: string;
	/** Participants the server said are no longer in the group, with the names they had. */
	gone: { id: string; name: string }[];
};

export type Overlay = {
	expenses: ExpenseRow[];
	/** The last queued change of each expense that has one, by expense id. */
	pending: Map<string, PendingMark>;
};

/**
 * The mirror's expenses with the queued changes applied on top: created and edited expenses show
 * their new values, deleted ones are marked deleted (`purge_at` stays empty until the server sets
 * it) and restored ones live again. An edit of an expense the mirror no longer has (it
 * was deleted elsewhere) stays visible, built from the edit, until the user decides what to do. The mirror itself keeps only what the server said, so
 * the feed can never overwrite a change that is still waiting, and discarding a change simply
 * removes it from the queue.
 */
export function overlayExpenses(
	mirrored: readonly ExpenseRow[],
	ops: readonly OutboxOp[],
	userId: string
): Overlay {
	const rows = new Map(mirrored.map((row) => [row.id, row]));
	const pending = new Map<string, PendingMark>();

	for (const op of [...ops].sort((a, b) => (a.seq as number) - (b.seq as number))) {
		const base = rows.get(op.expense);
		if (op.type === 'delete') {
			if (base) rows.set(op.expense, { ...base, deleted_at: stamp(op.createdAt), purge_at: '' });
		} else if (op.type === 'restore') {
			if (base) rows.set(op.expense, { ...base, deleted_at: '', purge_at: '' });
		} else if (op.payload) {
			rows.set(
				op.expense,
				buildExpenseRow({
					id: op.expense,
					group: op.group,
					values: op.payload,
					userId,
					at: op.createdAt,
					base
				})
			);
		}
		pending.set(op.expense, {
			opId: op.opId,
			type: op.type,
			status: op.status,
			failure: op.failure,
			conflict: op.conflict,
			error: op.lastError,
			gone: (op.gone ?? []).map((id) => ({ id, name: op.participantNames?.[id] ?? '' }))
		});
	}
	return { expenses: [...rows.values()], pending };
}
