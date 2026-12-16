import Dexie, { type Table, type Transaction } from 'dexie';
import type { OutboxOp } from '../outbox/types.js';
import type {
	ActivityRow,
	CategoryRow,
	DocumentRow,
	ExpenseRow,
	GroupRow,
	MetaRow,
	ParticipantRow,
	DocumentFileRow,
	PendingDocumentRow,
	PendingFavoriteRow,
	PrefsRow,
	RateCacheRow,
	SeriesRow,
	SummaryRow
} from './types.js';

export const DB_PREFIX = 'bananasplit:';

export const dbName = (userId: string) => `${DB_PREFIX}${userId}`;

export type SchemaVersion = {
	version: number;
	/** Only the tables this version adds or changes; `null` drops a table. */
	stores: Record<string, string | null>;
	upgrade?: (tx: Transaction) => PromiseLike<unknown> | void;
};

/**
 * Append a version for every schema change and never edit an earlier one: browsers upgrade each
 * user's database through the versions in order, running `upgrade` to migrate the rows.
 */
export const SCHEMA_VERSIONS: SchemaVersion[] = [
	{
		version: 1,
		stores: {
			groups: 'id',
			participants: 'id, group',
			categories: 'id, key',
			expenses: 'id, group, [group+expense_date], series',
			recurring_series: 'id, group',
			activities: 'id, group, [group+time]',
			prefs: 'id, group',
			documents: 'id, group, expense',
			meta: 'key'
		}
	},
	{
		version: 2,
		stores: { outbox: '++seq, group, expense, status' }
	},
	{
		version: 3,
		stores: { summaries: 'group', pending_prefs: 'group' }
	},
	{
		version: 4,
		stores: { pending_documents: 'id, group', rate_cache: 'key' }
	},
	{
		version: 5,
		stores: { document_files: 'key, id, group, lastUsed' }
	},
	{
		// Expense numbers (bananasplit#192) were filled in on the server without changing `rev` or
		// `updated`, so the change feed would never resend them: forget the cursors, and the next
		// sync of each group is a full snapshot that brings them.
		version: 6,
		stores: {},
		upgrade: (tx) => tx.table('meta').where('key').startsWith('cursor:').delete()
	}
];

export const GROUP_TABLES = [
	'participants',
	'expenses',
	'recurring_series',
	'activities',
	'documents',
	'prefs'
] as const;

/** One database per signed-in user. Nothing else may open it: see `Repo`. */
export class MirrorDb extends Dexie {
	declare groups: Table<GroupRow, string>;
	declare participants: Table<ParticipantRow, string>;
	declare categories: Table<CategoryRow, string>;
	declare expenses: Table<ExpenseRow, string>;
	declare recurring_series: Table<SeriesRow, string>;
	declare activities: Table<ActivityRow, string>;
	declare prefs: Table<PrefsRow, string>;
	declare documents: Table<DocumentRow, string>;
	declare meta: Table<MetaRow, string>;
	declare outbox: Table<OutboxOp, number>;
	declare summaries: Table<SummaryRow, string>;
	declare pending_prefs: Table<PendingFavoriteRow, string>;
	declare pending_documents: Table<PendingDocumentRow, string>;
	declare rate_cache: Table<RateCacheRow, string>;
	declare document_files: Table<DocumentFileRow, string>;

	constructor(
		readonly userId: string,
		versions: SchemaVersion[] = SCHEMA_VERSIONS
	) {
		super(dbName(userId));
		for (const { version, stores, upgrade } of versions) {
			const definition = this.version(version).stores(stores);
			if (upgrade) definition.upgrade(upgrade);
		}
	}
}

export async function deleteMirror(userId: string): Promise<void> {
	await Dexie.delete(dbName(userId));
}

/** Deletes every mirror database on this origin except the one for `keepUserId`. */
export async function deleteOtherMirrors(keepUserId: string | null): Promise<void> {
	const names = await Dexie.getDatabaseNames();
	const keep = keepUserId === null ? null : dbName(keepUserId);
	await Promise.all(
		names.filter((name) => name.startsWith(DB_PREFIX) && name !== keep).map((n) => Dexie.delete(n))
	);
}
