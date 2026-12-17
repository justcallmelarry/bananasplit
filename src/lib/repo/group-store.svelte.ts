import { getBalances, type Balances } from '../balances.js';
import { enqueueOp } from '../db/outbox.js';
import { getGroupCursor } from '../db/write.js';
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
import { compareDeleted, partitionExpenses } from '../groups/deleted-expenses.js';
import { expenseRowToLedger } from '../pb-mappers.js';
import type { RateSource } from '../rates/rate-cache.js';
import { newRecordId } from '../records.js';
import type { ExpenseFormValues } from '../schemas.js';
import { isNetworkError } from '../pb-errors.js';
import type { StoreContext } from './context.js';
import { ACTIVITY_LIMIT } from './remote.js';
import { syncGroup } from './group-sync.js';
import { Live } from './live.svelte.js';
import type { RealtimeEvent } from './realtime.js';
import { SyncState, type SyncOutcome } from './sync-state.svelte.js';

/** Newest first; entries with the same time by id, so the order never flickers. */
export function compareActivities(a: ActivityRow, b: ActivityRow): number {
	if (a.time !== b.time) return a.time < b.time ? 1 : -1;
	return a.id < b.id ? 1 : -1;
}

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
	/** The group's own data has been pulled at least once; the overview alone brings only the group. */
	synced: boolean;
	participants: ParticipantRow[];
	/** Live expenses, newest first: what balances, stats, search and export see. */
	expenses: ExpenseRow[];
	/** Soft-deleted expenses waiting for their purge (bananasplit#177), most recently deleted first. */
	deletedExpenses: ExpenseRow[];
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
	synced: false,
	participants: [],
	expenses: [],
	deletedExpenses: [],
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
	/**
	 * Entries older than the newest 100 kept in the mirror, fetched on demand and held in memory
	 * only: each sync replaces the mirrored 100, and offline the page falls back to those.
	 */
	private older = $state.raw<ActivityRow[]>([]);
	private olderExhausted = $state(false);
	/** Each expense's whole history as last fetched, for the entries beyond the mirrored 100. */
	private histories = $state.raw(new Map<string, ActivityRow[]>());
	/** `offline`: the next page needs a connection; `error`: the server failed; both can be retried. */
	olderStatus = $state<'idle' | 'loading' | 'offline' | 'error'>('idle');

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
						db.outbox,
						db.meta
					],
					async (): Promise<GroupView> => {
						const [
							group,
							participants,
							mirrored,
							series,
							activities,
							documents,
							prefs,
							ops,
							cursor
						] = await Promise.all([
							db.groups.get(groupId),
							db.participants.where('group').equals(groupId).toArray(),
							db.expenses.where('group').equals(groupId).toArray(),
							db.recurring_series.where('group').equals(groupId).toArray(),
							db.activities.where('group').equals(groupId).toArray(),
							db.documents.where('group').equals(groupId).toArray(),
							db.prefs.where('group').equals(groupId).first(),
							db.outbox.where('group').equals(groupId).toArray(),
							getGroupCursor(db, groupId)
						]);
						const { expenses, pending } = overlayExpenses(mirrored, ops, ctx.userId);
						const { live, deleted } = partitionExpenses(expenses);
						return {
							group,
							synced: cursor !== '',
							participants: participants.sort((a, b) =>
								a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
							),
							expenses: live.sort(compareExpenses),
							deletedExpenses: deleted.sort(compareDeleted),
							series,
							activities: activities.sort(compareActivities),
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
	get synced() {
		return this.view.value.synced;
	}
	get participants() {
		return this.view.value.participants;
	}
	/** Live expenses only; a deleted one is in `deletedExpenses`. */
	get expenses() {
		return this.view.value.expenses;
	}
	get deletedExpenses() {
		return this.view.value.deletedExpenses;
	}
	/** One expense by id, live or deleted. */
	expense(id: string | undefined): ExpenseRow | undefined {
		if (!id) return undefined;
		const { expenses, deletedExpenses } = this.view.value;
		return expenses.find((e) => e.id === id) ?? deletedExpenses.find((e) => e.id === id);
	}
	/** Live and deleted expenses together, for what names any of them (the log, participants in use). */
	get allExpenses() {
		const { expenses, deletedExpenses } = this.view.value;
		return deletedExpenses.length ? [...expenses, ...deletedExpenses] : expenses;
	}
	get series() {
		return this.view.value.series;
	}
	/** The mirrored newest entries followed by any older ones fetched since, newest first. */
	get activities() {
		const newest = this.view.value.activities;
		if (this.older.length === 0) return newest;
		const known = new Set(newest.map((a) => a.id));
		return [...newest, ...this.older.filter((a) => !known.has(a.id))].sort(compareActivities);
	}

	/** The mirror is full, so the server may hold older entries that have not been fetched. */
	get hasOlderActivities() {
		return this.view.value.activities.length >= ACTIVITY_LIMIT && !this.olderExhausted;
	}

	/**
	 * One expense's entries, newest first: what the device holds joined with its whole history when
	 * `loadExpenseHistory` fetched it, so offline it is what the mirror has.
	 */
	expenseActivities(expenseId: string): ActivityRow[] {
		const held = this.activities.filter((a) => a.expense === expenseId);
		const fetched = this.histories.get(expenseId);
		if (!fetched) return held;
		const known = new Set(held.map((a) => a.id));
		return [...held, ...fetched.filter((a) => !known.has(a.id))].sort(compareActivities);
	}

	/** Fetches an expense's whole history; without a connection or on an error it keeps what it has. */
	async loadExpenseHistory(expenseId: string): Promise<void> {
		if (this.ctx.signals.online && !this.ctx.signals.online()) return;
		try {
			const rows = await this.ctx.remote.loadExpenseActivities(this.groupId, expenseId);
			this.histories = new Map(this.histories).set(expenseId, rows);
		} catch {
			// The page shows what the device holds.
		}
	}

	/** Fetches the next page of older entries, from the oldest one known. */
	async loadOlderActivities(): Promise<void> {
		if (this.olderStatus === 'loading' || !this.hasOlderActivities) return;
		if (this.ctx.signals.online && !this.ctx.signals.online()) {
			this.olderStatus = 'offline';
			return;
		}
		this.olderStatus = 'loading';
		try {
			const oldest = this.older.at(-1) ?? (await this.oldestMirroredActivity());
			if (!oldest) {
				this.olderStatus = 'idle';
				return;
			}
			const page = await this.ctx.remote.loadActivitiesBefore(this.groupId, {
				time: oldest.time,
				id: oldest.id
			});
			this.older = [...this.older, ...page];
			if (page.length < ACTIVITY_LIMIT) this.olderExhausted = true;
			this.olderStatus = 'idle';
		} catch (err) {
			this.olderStatus = isNetworkError(err) ? 'offline' : 'error';
		}
	}
	/**
	 * Every entry of the log, fetching the older pages first (the export wants the whole log).
	 * `complete` is false when no connection or a server error stopped it, so the entries are only
	 * what the device holds.
	 */
	async loadAllActivities(): Promise<{ activities: ActivityRow[]; complete: boolean }> {
		while (this.hasOlderActivities) {
			const before = this.older.length;
			await this.loadOlderActivities();
			if (this.olderStatus !== 'idle' || this.older.length === before) break;
		}
		return { activities: this.activities, complete: !this.hasOlderActivities };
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

	/** The last entry of the mirrored window, read from the database (the live view trails it). */
	private async oldestMirroredActivity(): Promise<ActivityRow | undefined> {
		const rows = await this.ctx.db.activities.where('group').equals(this.groupId).toArray();
		return rows.sort(compareActivities).at(-1);
	}

	/**
	 * Pulls what changed from the server's change feed; a group that is gone is removed locally.
	 * New entries push the mirrored window down, so older pages that were fetched no longer join
	 * it: they are dropped and the first of them fetched again from the new edge.
	 */
	async refresh(): Promise<SyncOutcome> {
		const edge = this.older.length > 0 ? (await this.oldestMirroredActivity())?.id : undefined;
		const outcome = await this.sync.run(() =>
			syncGroup(this.ctx.db, this.ctx.remote, this.groupId)
		);
		if (edge !== undefined && (await this.oldestMirroredActivity())?.id !== edge) {
			this.older = [];
			this.olderExhausted = false;
			await this.loadOlderActivities();
		}
		return outcome;
	}

	/**
	 * Whether the mirror already holds what a realtime event announces, as when it is the echo of a
	 * change this device just made and synced. Only expenses and log entries can tell; for anything
	 * else the answer is no.
	 */
	async isKnown({ collection, action, record }: RealtimeEvent): Promise<boolean> {
		const { db } = this.ctx;
		if (collection === 'activities') return (await db.activities.get(record.id)) !== undefined;
		if (collection !== 'expenses') return false;
		const mirrored = await db.expenses.get(record.id);
		if (action === 'delete') return mirrored === undefined;
		return mirrored !== undefined && mirrored.rev >= Number(record.rev);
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
			participantNames: this.namesIn(values),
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
			participantNames: this.namesIn(values),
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
		const shown = this.expense(expenseId);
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

	/** Takes back a deleted expense; queued like any change, so it works offline. */
	async restoreExpense(expenseId: string): Promise<void> {
		const base = await this.ctx.db.expenses.get(expenseId);
		await this.queue({
			opId: newRecordId(),
			type: 'restore',
			group: this.groupId,
			expense: expenseId,
			payload: null,
			baseRev: null,
			title: this.expense(expenseId)?.title ?? base?.title ?? '',
			rateSource: null,
			createdAt: this.ctx.now()
		});
		this.ctx.kickOutbox();
	}

	/** The names of the participants a change refers to, as they are now. */
	private namesIn(values: ExpenseFormValues): Record<string, string> {
		const wanted = new Set([values.paidBy, ...values.paidFor.map((row) => row.participant)]);
		return Object.fromEntries(
			this.participants.filter((p) => wanted.has(p.id)).map((p) => [p.id, p.name])
		);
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
