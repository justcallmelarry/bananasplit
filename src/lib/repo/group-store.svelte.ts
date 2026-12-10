import { getBalances, type Balances } from '../balances.js';
import { deleteExpenseRow, putExpense, removeGroup, replaceGroup } from '../db/write.js';
import type {
	ActivityRow,
	DocumentRow,
	ExpenseRow,
	GroupRow,
	ParticipantRow,
	PrefsRow,
	SeriesRow
} from '../db/types.js';
import { expenseRowToLedger } from '../pb-mappers.js';
import { newRecordId } from '../records.js';
import type { ExpenseFormValues } from '../schemas.js';
import type { StoreContext } from './context.js';
import { Live } from './live.svelte.js';
import { SyncState, type SyncOutcome } from './sync-state.svelte.js';

/** Newest date first; ties by creation time, then id, so the order never flickers. */
export function compareExpenses(a: ExpenseRow, b: ExpenseRow): number {
	if (a.expense_date !== b.expense_date) return a.expense_date < b.expense_date ? 1 : -1;
	if (a.created !== b.created) return a.created < b.created ? 1 : -1;
	return a.id < b.id ? 1 : -1;
}

export type GroupView = {
	group: GroupRow | undefined;
	participants: ParticipantRow[];
	expenses: ExpenseRow[];
	series: SeriesRow[];
	activities: ActivityRow[];
	documents: DocumentRow[];
	prefs: PrefsRow | undefined;
};

const EMPTY_VIEW: GroupView = {
	group: undefined,
	participants: [],
	expenses: [],
	series: [],
	activities: [],
	documents: [],
	prefs: undefined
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
						db.prefs
					],
					async (): Promise<GroupView> => {
						const [group, participants, expenses, series, activities, documents, prefs] =
							await Promise.all([
								db.groups.get(groupId),
								db.participants.where('group').equals(groupId).toArray(),
								db.expenses.where('group').equals(groupId).toArray(),
								db.recurring_series.where('group').equals(groupId).toArray(),
								db.activities.where('group').equals(groupId).toArray(),
								db.documents.where('group').equals(groupId).toArray(),
								db.prefs.where('group').equals(groupId).first()
							]);
						return {
							group,
							participants: participants.sort((a, b) =>
								a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1
							),
							expenses: expenses.sort(compareExpenses),
							series,
							activities: activities.sort((a, b) => (a.time < b.time ? 1 : -1)),
							documents,
							prefs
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

	get ready() {
		return this.view.ready;
	}

	/** Revalidates from the server; a group that is gone or no longer visible is removed locally. */
	refresh(): Promise<SyncOutcome> {
		return this.sync.run(async () => {
			const snapshot = await this.ctx.remote.loadGroup(this.groupId);
			if (snapshot) await replaceGroup(this.ctx.db, snapshot);
			else await removeGroup(this.ctx.db, this.groupId);
		});
	}

	/** `id` is minted up front (`newRecordId()`) when the caller shows a preview seeded with it. */
	async createExpense(values: ExpenseFormValues, id = newRecordId()): Promise<ExpenseRow> {
		const row = await this.ctx.remote.createExpense(this.groupId, values, id);
		await this.writeThrough(() => putExpense(this.ctx.db, row));
		return row;
	}

	async updateExpense(expenseId: string, values: ExpenseFormValues): Promise<ExpenseRow> {
		const row = await this.ctx.remote.updateExpense(this.groupId, expenseId, values);
		await this.writeThrough(() => putExpense(this.ctx.db, row));
		return row;
	}

	async deleteExpense(expenseId: string): Promise<void> {
		await this.ctx.remote.deleteExpense(this.groupId, expenseId);
		await this.writeThrough(() => deleteExpenseRow(this.ctx.db, expenseId));
	}

	/**
	 * The server already accepted the write, so a failing mirror update must not fail the action.
	 * A refresh repairs the mirror and also brings in the activity entry and series the server
	 * created; a full disk is reported through `StorageHealth` instead.
	 */
	private async writeThrough(write: () => Promise<void>): Promise<void> {
		try {
			await write();
		} catch (err) {
			this.ctx.health.noteWriteError(err);
		}
		void this.refresh();
	}

	dispose() {
		this.view.dispose();
	}
}
