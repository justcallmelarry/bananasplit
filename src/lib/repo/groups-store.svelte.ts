import { putPrefs, replaceOverview, setMeta } from '../db/write.js';
import type { CategoryRow, GroupRow, ParticipantRow, PrefsRow } from '../db/types.js';
import type { PrefsInput } from './remote.js';
import type { StoreContext } from './context.js';
import { Live } from './live.svelte.js';
import { SyncState, type SyncOutcome } from './sync-state.svelte.js';

type OverviewView = {
	groups: GroupRow[];
	participants: ParticipantRow[];
	prefs: PrefsRow[];
	categories: CategoryRow[];
};

const EMPTY_OVERVIEW: OverviewView = { groups: [], participants: [], prefs: [], categories: [] };

/** The user's groups and personal preferences, plus the categories every group shares. */
export class GroupsStore {
	readonly sync: SyncState;
	readonly favoriteIds: Set<string>;
	private readonly view: Live<OverviewView>;

	constructor(private readonly ctx: StoreContext) {
		this.sync = new SyncState(ctx, 'overview');
		const { db } = ctx;
		this.view = new Live(
			() =>
				db.transaction('r', [db.groups, db.participants, db.prefs, db.categories], async () => {
					const [groups, participants, prefs, categories] = await Promise.all([
						db.groups.toArray(),
						db.participants.toArray(),
						db.prefs.toArray(),
						db.categories.toCollection().sortBy('sort_order')
					]);
					return { groups, participants, prefs, categories };
				}),
			EMPTY_OVERVIEW
		);
		this.favoriteIds = $derived(
			new Set(this.view.value.prefs.filter((p) => p.favorite).map((p) => p.group))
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

	/** True once the mirror has answered. */
	get ready() {
		return this.view.ready;
	}

	/** Revalidates from the server and writes the result through to the mirror. */
	refresh(): Promise<SyncOutcome> {
		return this.sync.run(async () => {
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

	setFavorite(groupId: string, favorite: boolean): Promise<PrefsRow> {
		return this.savePrefs({ group: groupId, favorite });
	}

	dispose() {
		this.view.dispose();
	}
}
