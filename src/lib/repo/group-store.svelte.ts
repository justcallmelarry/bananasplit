import { getBalances, type Balances } from '../balances.js';
import { enqueueOp } from '../db/outbox.js';
import type {
	ActivityRow,
	DocumentRow,
	ExpenseRow,
	GroupRow,
	ParticipantRow,
	PrefsRow,
	SeriesRow
} from '../db/types.js';
import {
	buildExpenseRow,
	overlayDocuments,
	overlayExpenses,
	type PendingMark
} from '../outbox/optimistic.js';
import type { NewOp, OutboxOp } from '../outbox/types.js';
import { expenseRowToLedger } from '../pb-mappers.js';
import type { RateSource } from '../rates/rate-cache.js';
import { newRecordId } from '../records.js';
import type { ExpenseFormValues } from '../schemas.js';
import type { StoreContext } from './context.js';
import { syncGroup } from './group-sync.js';
import { Live } from './live.svelte.js';
import { SyncState, type SyncOutcome } from './sync-state.svelte.js';

/** Newest date first; ties by creation time, then id, so the order never flickers. */
export function compareExpenses(a: ExpenseRow, b: ExpenseRow): number {
	if (a.expense_date !== b.expense_date) return a.expense_date < b.expense_date ? 1 : -1;
	if (a.created !== b.created) return a.created < b.created ? 1 : -1;
	return a.id < b.id ? 1 : -1;
}

/** What the form knows about an expense beyond its values. */
export type ExpenseMeta = { rateSource?: RateSource | null };

export type GroupView = {
	group: GroupRow | undefined;
	participants: ParticipantRow[];
	expenses: ExpenseRow[];
	series: SeriesRow[];
	activities: ActivityRow[];
	documents: DocumentRow[];
	prefs: PrefsRow | undefined;
	/** This group's queued changes. */
	ops: OutboxOp[];
	/** The last queued change of each expense that has one. */
	pending: Map<string, PendingMark>;
};

const EMPTY_VIEW: GroupView = {
	group: undefined,
	participants: [],
	expenses: [],
	series: [],
	activities: [],
	documents: [],
	prefs: undefined,
	ops: [],
	pending: new Map()
};

/**
 * Everything the group screens read, from the mirror, with writes that go through to it. All of
 * it comes from one read transaction, so a screen never sees expenses without their participants.
 */
export class GroupStore {
	readonly sync: SyncState;
	/** Computed on the mirror from the stored owed amounts, so it works offline. */
	readonly balances: Balances;
	private readonly view: Live<GroupView>;

	constructor(
		readonly groupId: string,
		private readonly ctx: StoreContext
	) {
		this.sync = new SyncState(ctx, `group:${groupId}`);
		const { db } = ctx;
		this.view = new Live(
			() =>
				db.transaction(
					'r',
					[
						db.groups,
						db.participants,
						db.expenses,
						db.recurring_series,
						db.activities,
						db.documents,
						db.prefs,
						db.outbox
					],
					async (): Promise<GroupView> => {
						const [group, participants, mirrored, series, activities, documents, prefs, ops] =
							await Promise.all([
								db.groups.get(groupId),
								db.participants.where('group').equals(groupId).toArray(),
								db.expenses.where('group').equals(groupId).toArray(),
								db.recurring_series.where('group').equals(groupId).toArray(),
								db.activities.where('group').equals(groupId).toArray(),
								db.documents.where('group').equals(groupId).toArray(),
								db.prefs.where('group').equals(groupId).first(),
								db.outbox.where('group').equals(groupId).toArray()
							]);
						const { expenses, pending } = overlayExpenses(mirrored, ops, ctx.userId);
						return {
							group,
							participants: participants.sort((a, b) =>
								a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
							),
							expenses: expenses.sort(compareExpenses),
							series,
							activities: activities.sort((a, b) => (a.time < b.time ? 1 : -1)),
							documents: overlayDocuments(documents, ops),
							prefs,
							ops,
							pending
						};
					}
				),
			EMPTY_VIEW
		);
		this.balances = $derived(getBalances(this.view.value.expenses.map(expenseRowToLedger)));
	}

	get group() {
		return this.view.value.group;
	}
	get participants() {
		return this.view.value.participants;
	}
	get expenses() {
		return this.view.value.expenses;
	}
	get series() {
		return this.view.value.series;
	}
	get activities() {
		return this.view.value.activities;
	}
	get documents() {
		return this.view.value.documents;
	}
	get prefs() {
		return this.view.value.prefs;
	}

	/** Queued changes of this group that the server has not accepted yet. */
	get unsyncedCount() {
		return this.view.value.ops.length;
	}

	/** Every expense's waiting change by expense id. */
	get marks() {
		return this.view.value.pending;
	}

	/** The state of an expense's waiting change, if it has one. */
	pendingMark(expenseId: string): PendingMark | undefined {
		return this.view.value.pending.get(expenseId);
	}

	get ready() {
		return this.view.ready;
	}

	/**
	 * Whether the mirror holds the group right now, read from the database rather than from the
	 * live view, which trails a finished sync by a moment.
	 */
	async isInMirror(): Promise<boolean> {
		return (await this.ctx.db.groups.get(this.groupId)) !== undefined;
	}

	/** Pulls what changed from the server's change feed; a group that is gone is removed locally. */
	refresh(): Promise<SyncOutcome> {
		return this.sync.run(() => syncGroup(this.ctx.db, this.ctx.remote, this.groupId));
	}

	/**
	 * Adds the expense to the outbox and shows it at once; the server hears of it when the runner
	 * gets to it, now if there is a connection. `id` is minted up front (`newRecordId()`) when the
	 * caller shows a preview seeded with it, so the preview's split is the stored one.
	 */
	async createExpense(
		values: ExpenseFormValues,
		id = newRecordId(),
		meta: ExpenseMeta = {}
	): Promise<ExpenseRow> {
		const at = this.ctx.now();
		await this.queue({
			opId: newRecordId(),
			type: 'create',
			group: this.groupId,
			expense: id,
			payload: values,
			baseRev: null,
			title: values.title,
			rateSource: meta.rateSource ?? null,
			createdAt: at
		});
		this.ctx.kickOutbox();
		return buildExpenseRow({ id, group: this.groupId, values, userId: this.ctx.userId, at });
	}

	async updateExpense(
		expenseId: string,
		values: ExpenseFormValues,
		meta: ExpenseMeta = {}
	): Promise<ExpenseRow> {
		const at = this.ctx.now();
		const base = await this.ctx.db.expenses.get(expenseId);
		await this.queue({
			opId: newRecordId(),
			type: 'update',
			group: this.groupId,
			expense: expenseId,
			payload: values,
			baseRev: base?.rev ?? null,
			title: values.title,
			rateSource: meta.rateSource ?? null,
			createdAt: at
		});
		this.ctx.kickOutbox();
		return buildExpenseRow({
			id: expenseId,
			group: this.groupId,
			values,
			userId: this.ctx.userId,
			at,
			base
		});
	}

	async deleteExpense(expenseId: string): Promise<void> {
		const base = await this.ctx.db.expenses.get(expenseId);
		const shown = this.expenses.find((e) => e.id === expenseId);
		await this.queue({
			opId: newRecordId(),
			type: 'delete',
			group: this.groupId,
			expense: expenseId,
			payload: null,
			baseRev: base?.rev ?? null,
			title: shown?.title ?? base?.title ?? '',
			rateSource: null,
			createdAt: this.ctx.now()
		});
		this.ctx.kickOutbox();
	}

	/** Queues a change; one that cannot be stored is reported to the user, not lost silently. */
	private async queue(op: NewOp): Promise<void> {
		try {
			await enqueueOp(this.ctx.db, op);
		} catch (err) {
			this.ctx.health.noteQueueFailure(err);
			throw err;
		}
		this.ctx.health.noteQueued();
	}

	dispose() {
		this.view.dispose();
	}
}
