import Dexie from 'dexie';
import { getBalances } from '../balances.js';
import { getGroupCursor, putPrefs, replaceOverview, setMeta } from '../db/write.js';
import type {
	CategoryRow,
	GroupRow,
	ParticipantRow,
	PendingFavoriteRow,
	PrefsRow,
	SummaryRow
} from '../db/types.js';
import { buildGlobalBalance, type CurrencyBalance } from '../groups/global-balance.js';
import {
	buildGroupCards,
	buildArchivedGroups,
	buildScheduledGroups,
	type ArchivedGroup,
	type GroupCard,
	type ScheduledGroup
} from '../groups/group-list.js';
import { overlayExpenses } from '../outbox/optimistic.js';
import { isDeletedExpense } from '../groups/deleted-expenses.js';
import { errorStatus } from '../pb-errors.js';
import { expenseRowToLedger } from '../pb-mappers.js';
import type { PrefsInput } from './remote.js';
import type { StoreContext } from './context.js';
import { Live } from './live.svelte.js';
import { SyncState, type SyncOutcome } from './sync-state.svelte.js';

type OverviewView = {
	groups: GroupRow[];
	participants: ParticipantRow[];
	prefs: PrefsRow[];
	categories: CategoryRow[];
	summaries: SummaryRow[];
	pendingFavorites: PendingFavoriteRow[];
	/** The latest expense date among the expenses the mirror holds, by group. */
	localLastExpense: Map<string, string>;
	/**
	 * The user's balance in each group whose expenses the mirror holds, waiting changes included,
	 * from the same balances code as the group's own page.
	 */
	localBalances: Map<string, number>;
	/** The mirror has been filled from the server at least once. */
	initialized: boolean;
};

const EMPTY_OVERVIEW: OverviewView = {
	groups: [],
	participants: [],
	prefs: [],
	categories: [],
	summaries: [],
	pendingFavorites: [],
	localLastExpense: new Map(),
	localBalances: new Map(),
	initialized: false
};

/** Statuses after which resending a favourite can never succeed: the group or the row is gone. */
const UNSENDABLE = new Set([400, 403, 404]);

/** The user's groups and personal preferences, plus the categories every group shares. */
export class GroupsStore {
	readonly sync: SyncState;
	/** Favourites, with changes made on this device that the server has not confirmed applied. */
	readonly favoriteIds: Set<string>;
	/** The groups list: favourites first, then the most recently active. */
	readonly cards: GroupCard[];
	/** What the user owes or is owed, per currency, for the global balance card. */
	readonly globalBalance: CurrencyBalance[];
	/** The groups waiting for their deletion date. */
	readonly scheduled: ScheduledGroup[];
	/** The groups the owner archived, most recently archived first. */
	readonly archived: ArchivedGroup[];
	private readonly prefsSync: SyncState;
	private readonly view: Live<OverviewView>;

	constructor(private readonly ctx: StoreContext) {
		this.sync = new SyncState(ctx, 'overview');
		this.prefsSync = new SyncState(ctx, 'prefs');
		const { db } = ctx;
		this.view = new Live(
			() =>
				db.transaction(
					'r',
					[
						db.groups,
						db.participants,
						db.prefs,
						db.categories,
						db.summaries,
						db.pending_prefs,
						db.expenses,
						db.outbox,
						db.meta
					],
					async () => {
						const [groups, participants, prefs, categories, summaries, pendingFavorites] =
							await Promise.all([
								db.groups.toArray(),
								db.participants.toArray(),
								db.prefs.toArray(),
								db.categories.toCollection().sortBy('sort_order'),
								db.summaries.toArray(),
								db.pending_prefs.toArray()
							]);
						const localLastExpense = new Map<string, string>();
						for (const { id } of groups) {
							const newest = await db.expenses
								.where('[group+expense_date]')
								.between([id, Dexie.minKey], [id, Dexie.maxKey])
								.reverse()
								.filter((row) => !isDeletedExpense(row))
								.first();
							if (newest) localLastExpense.set(id, newest.expense_date);
						}
						const localBalances = new Map<string, number>();
						for (const { id } of groups) {
							const mine = participants.find((p) => p.group === id && p.user === ctx.userId);
							if (!mine || (await getGroupCursor(db, id)) === '') continue;
							const [mirrored, ops] = await Promise.all([
								db.expenses.where('group').equals(id).toArray(),
								db.outbox.where('group').equals(id).toArray()
							]);
							const { expenses } = overlayExpenses(mirrored, ops, ctx.userId);
							localBalances.set(
								id,
								getBalances(expenses.filter((e) => !isDeletedExpense(e)).map(expenseRowToLedger))[
									mine.id
								]?.total ?? 0
							);
						}
						const initialized = (await db.meta.get('initialized'))?.value === true;
						return {
							initialized,
							groups,
							participants,
							prefs,
							categories,
							summaries,
							pendingFavorites,
							localLastExpense,
							localBalances
						};
					}
				),
			EMPTY_OVERVIEW
		);
		this.favoriteIds = $derived.by(() => {
			const ids = new Set(this.view.value.prefs.filter((p) => p.favorite).map((p) => p.group));
			for (const { group, favorite } of this.view.value.pendingFavorites) {
				if (favorite) ids.add(group);
				else ids.delete(group);
			}
			return ids;
		});
		this.scheduled = $derived(buildScheduledGroups(this.view.value.groups, ctx.userId));
		this.archived = $derived(buildArchivedGroups(this.view.value.groups, ctx.userId));
		this.globalBalance = $derived(
			buildGlobalBalance({
				userId: ctx.userId,
				groups: this.view.value.groups,
				participants: this.view.value.participants,
				summaries: this.view.value.summaries,
				local: this.view.value.localBalances
			})
		);
		this.cards = $derived(
			buildGroupCards({
				userId: ctx.userId,
				groups: this.view.value.groups,
				participants: this.view.value.participants,
				favoriteIds: this.favoriteIds,
				summaries: this.view.value.summaries,
				localBalances: this.view.value.localBalances,
				localLastExpense: this.view.value.localLastExpense
			})
		);
	}

	get groups() {
		return this.view.value.groups;
	}
	get participants() {
		return this.view.value.participants;
	}
	get prefs() {
		return this.view.value.prefs;
	}
	get categories() {
		return this.view.value.categories;
	}

	/** The mirror holds a completed sync, so an empty list means "no groups", not "not loaded". */
	get synced() {
		return this.view.value.initialized;
	}

	/** True once the mirror has answered. */
	get ready() {
		return this.view.ready;
	}

	/** Revalidates from the server and writes the result through to the mirror. */
	refresh(): Promise<SyncOutcome> {
		return this.sync.run(async () => {
			await this.flushFavorites();
			const snapshot = await this.ctx.remote.loadOverview();
			await replaceOverview(this.ctx.db, snapshot);
			await setMeta(this.ctx.db, 'initialized', true);
			await this.ctx.onOverviewSynced();
		});
	}

	/** Saves a preference on the server, then in the mirror. */
	async savePrefs(input: PrefsInput): Promise<PrefsRow> {
		const existing = this.prefs.find((p) => p.group === input.group);
		const row = await this.ctx.remote.savePrefs({ ...input, id: input.id ?? existing?.id });
		try {
			await putPrefs(this.ctx.db, row);
		} catch (err) {
			if (!this.ctx.health.noteWriteError(err)) void this.refresh();
		}
		return row;
	}

	/**
	 * Stars or unstars a group. The choice is stored on this device first, so it works offline and
	 * shows at once, and is sent when the server can be reached.
	 */
	async setFavorite(groupId: string, favorite: boolean): Promise<void> {
		await this.ctx.db.pending_prefs.put({ group: groupId, favorite });
		void this.flushFavorites();
	}

	/** Sends the waiting favourite changes; stops at the first failure and leaves the rest queued. */
	flushFavorites(): Promise<SyncOutcome> {
		return this.prefsSync.run(() => this.sendFavorites());
	}

	private async sendFavorites(): Promise<void> {
		const { db, remote } = this.ctx;
		for (const pending of await db.pending_prefs.toArray()) {
			const existing = await db.prefs.where('group').equals(pending.group).first();
			let row: PrefsRow;
			try {
				row = await remote.savePrefs({
					id: existing?.id,
					group: pending.group,
					favorite: pending.favorite
				});
			} catch (err) {
				const status = errorStatus(err);
				if (status === null || !UNSENDABLE.has(status)) throw err;
				await db.pending_prefs.delete(pending.group);
				continue;
			}
			await db.transaction('rw', [db.prefs, db.pending_prefs], async () => {
				await db.prefs.put(row);
				const current = await db.pending_prefs.get(pending.group);
				if (current?.favorite === pending.favorite) await db.pending_prefs.delete(pending.group);
			});
		}
	}

	dispose() {
		this.view.dispose();
	}
}
