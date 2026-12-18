import { ClientResponseError } from 'pocketbase';
import { getBalances } from '../balances.js';
import { expenseRowToLedger } from '../pb-mappers.js';
import { computeOwed } from '../splits/index.js';
import type {
	ActivityRow,
	ExpenseRow,
	GroupRow,
	GroupSnapshot,
	OverviewSnapshot,
	ParticipantRow,
	PrefsRow,
	RateEntry
} from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import {
	RemoteConflictError,
	ACTIVITY_LIMIT,
	type ActivityCursor,
	type DocumentUpload,
	type ExpenseWrite,
	type GroupChanges,
	type PrefsInput,
	type RemoteSource
} from './remote.js';

const STAMP = '2026-01-01 00:00:00.000Z';

export const group = (id: string, members: string[] = ['u1']): GroupRow => ({
	id,
	name: `Group ${id}`,
	information: '',
	currency: '$',
	currency_code: 'USD',
	owner: members[0],
	members,
	invite_key: 'k'.repeat(32),
	delete_at: '',
	archived_at: '',
	hidden_categories: [],
	pairwise_debts: false,
	rev: 0,
	created: STAMP,
	updated: STAMP
});

export const participant = (id: string, groupId: string, user = ''): ParticipantRow => ({
	id,
	group: groupId,
	name: id,
	user,
	rev: 0,
	created: STAMP,
	updated: STAMP
});

export function expenseRow(
	id: string,
	groupId: string,
	paidBy: string,
	amount: number,
	paidFor: string[],
	date = '2026-03-01'
): ExpenseRow {
	const owed = computeOwed({
		seed: id,
		amount,
		splitMode: 'EVENLY',
		paidFor: paidFor.map((participant) => ({ participant, shares: 100 }))
	});
	return {
		id,
		group: groupId,
		expense_date: date,
		title: `Expense ${id}`,
		category: '',
		amount,
		original_amount: 0,
		original_currency: '',
		conversion_rate: 0,
		paid_by: paidBy,
		is_reimbursement: false,
		split_mode: 'EVENLY',
		notes: '',
		recurrence_rule: 'NONE',
		series: '',
		created_by: 'u1',
		rev: 1,
		external_source: '',
		external_id: '',
		created: STAMP,
		updated: STAMP,
		paid_for: [...owed].map(([participant, owedAmount]) => ({
			participant,
			shares: 100,
			amount: owedAmount
		}))
	};
}

export function formValues(
	title: string,
	paidBy: string,
	amount: number,
	paidFor: string[]
): ExpenseFormValues {
	return {
		expenseDate: '2026-04-01',
		title,
		category: '',
		amount,
		paidBy,
		paidFor: paidFor.map((participant) => ({ participant, shares: 100 })),
		splitMode: 'EVENLY',
		isReimbursement: false,
		notes: '',
		documents: []
	} as unknown as ExpenseFormValues;
}

export const FAKE_DELETED_AT = '2026-04-02 10:00:00.000Z';
export const FAKE_PURGE_AT = '2099-05-02 10:00:00.000Z';

export const networkError = () => new ClientResponseError({ status: 0, response: {} });

/** An in-memory server: what the tests change is "the server's truth". */
export class FakeRemote implements RemoteSource {
	online = true;
	calls: string[] = [];
	groups = new Map<string, GroupSnapshot>();
	categories = [
		{ id: 'c2', key: 'b.two', grouping: 'B', name: 'Two', sort_order: 2, spliit_id: 2 },
		{ id: 'c1', key: 'a.one', grouping: 'A', name: 'One', sort_order: 1, spliit_id: 1 }
	];
	prefs: PrefsRow[] = [];
	private nextId = 1;
	/** What each cursor handed out has seen, so the next pull can answer with the difference. */
	private served = new Map<string, GroupSnapshot>();
	/** Resolves a pending `pullChanges` call by hand when set. */
	gate: Promise<void> | null = null;

	constructor(private readonly userId = 'u1') {
		const snapshot: GroupSnapshot = {
			group: group('g1', [userId]),
			participants: [participant('alice', 'g1', userId), participant('bob', 'g1')],
			expenses: [expenseRow('e1', 'g1', 'alice', 3000, ['alice', 'bob'])],
			series: [],
			activities: [],
			documents: []
		};
		this.groups.set('g1', snapshot);
	}

	/** Errors to throw, once each in order, for calls whose name starts with the key. */
	failures = new Map<string, unknown[]>();
	/** Expense ids that were deleted, so a later edit of one is a conflict, not a 404. */
	deletedIds = new Set<string>();

	private check(call: string) {
		this.calls.push(call);
		if (!this.online) throw networkError();
		for (const [prefix, errors] of this.failures) {
			if (call.startsWith(prefix) && errors.length > 0) throw errors.shift();
		}
	}

	private delivered = new Map<string, number>();

	/** How many create requests for an id reached the server, to prove a replay is harmless. */
	creates(id: string): number {
		return this.delivered.get(id) ?? 0;
	}

	/** What the server's balances route would say for the signed-in user. */
	private balanceOf(snapshot: GroupSnapshot): number {
		const mine = snapshot.participants.find((p) => p.user === this.userId);
		if (!mine) return 0;
		return (
			getBalances(snapshot.expenses.filter((e) => !e.deleted_at).map(expenseRowToLedger))[mine.id]
				?.total ?? 0
		);
	}

	async loadOverview(): Promise<OverviewSnapshot> {
		this.check('loadOverview');
		const all = [...this.groups.values()];
		return {
			groups: all.map((s) => s.group),
			participants: all.flatMap((s) => s.participants),
			prefs: this.prefs,
			categories: this.categories,
			summaries: all.map((s) => ({
				group: s.group.id,
				last_expense_date:
					s.expenses
						.filter((e) => !e.deleted_at)
						.map((e) => e.expense_date)
						.sort()
						.at(-1) ?? '',
				balance: this.balanceOf(s)
			}))
		};
	}

	/**
	 * A feed over whatever `groups` holds: the cursor names the snapshot a client was last given,
	 * and a pull answers with the rows that differ from it, so tests can change the "server" by
	 * editing `groups` directly. An unknown cursor asks for a resync.
	 */
	async pullChanges(groupId: string, cursor: string): Promise<GroupChanges | null> {
		this.check(`pullChanges:${groupId}`);
		await this.gate;
		const current = this.groups.get(groupId);
		if (!current) return null;

		const before = cursor === '' ? undefined : this.served.get(cursor);
		if (cursor !== '' && !before) {
			return { ...emptyDelta(), cursor: '', hasMore: false, resyncRequired: true };
		}
		const next = `fake-${this.nextId++}`;
		this.served.set(next, structuredClone(current));

		const changed = <T extends { id: string }>(now: T[], was: T[] = []) =>
			structuredClone(
				now.filter(
					(row) => JSON.stringify(row) !== JSON.stringify(was.find((r) => r.id === row.id))
				)
			);
		const gone = <T extends { id: string }>(collection: string, now: T[], was: T[] = []) =>
			was.filter((row) => !now.some((r) => r.id === row.id)).map((r) => ({ collection, id: r.id }));

		const expenses = changed(current.expenses, before?.expenses);
		return {
			cursor: next,
			hasMore: false,
			resyncRequired: false,
			group:
				JSON.stringify(current.group) === JSON.stringify(before?.group)
					? null
					: structuredClone(current.group),
			participants: changed(current.participants, before?.participants),
			expenses,
			series: changed(current.series, before?.series),
			documents: structuredClone(
				current.documents.filter((d) => expenses.some((e) => e.id === d.expense))
			),
			deleted: [
				...gone('expenses', current.expenses, before?.expenses),
				...gone('participants', current.participants, before?.participants),
				...gone('recurring_series', current.series, before?.series)
			]
		};
	}

	async loadActivities(groupId: string): Promise<ActivityRow[]> {
		this.check(`loadActivities:${groupId}`);
		return structuredClone(this.newestFirst(groupId).slice(0, ACTIVITY_LIMIT));
	}

	async loadActivitiesBefore(
		groupId: string,
		cursor: ActivityCursor,
		limit = ACTIVITY_LIMIT
	): Promise<ActivityRow[]> {
		this.check(`loadActivitiesBefore:${groupId}`);
		const older = this.newestFirst(groupId).filter(
			(a) => a.time < cursor.time || (a.time === cursor.time && a.id < cursor.id)
		);
		return structuredClone(older.slice(0, limit));
	}

	async loadExpenseActivities(groupId: string, expenseId: string): Promise<ActivityRow[]> {
		this.check(`loadExpenseActivities:${groupId}`);
		return structuredClone(this.newestFirst(groupId).filter((a) => a.expense === expenseId));
	}

	private newestFirst(groupId: string): ActivityRow[] {
		return [...(this.groups.get(groupId)?.activities ?? [])].sort((a, b) =>
			a.time === b.time ? (a.id < b.id ? 1 : -1) : a.time < b.time ? 1 : -1
		);
	}

	async createExpense(
		groupId: string,
		values: ExpenseFormValues,
		clientId?: string
	): Promise<ExpenseWrite> {
		const id = clientId ?? `new${this.nextId++}`;
		this.check(`createExpense:${id}`);
		this.delivered.set(id, (this.delivered.get(id) ?? 0) + 1);
		const snapshot = this.groups.get(groupId);
		if (!snapshot) throw new ClientResponseError({ status: 404, response: {} });
		const existing = snapshot.expenses.find((e) => e.id === id);
		if (existing) return { expense: structuredClone(existing), documents: [] };
		if (this.deletedIds.has(id)) throw new RemoteConflictError('deleted', null);
		const row = {
			...expenseRow(
				id,
				groupId,
				values.paidBy,
				values.amount,
				values.paidFor.map((p) => p.participant),
				values.expenseDate
			),
			title: values.title,
			notes: values.notes ?? ''
		};
		snapshot.expenses.push(row);
		return { expense: structuredClone(row), documents: [] };
	}

	async updateExpense(
		groupId: string,
		expenseId: string,
		values: ExpenseFormValues,
		baseRev?: number
	): Promise<ExpenseWrite> {
		this.check(`updateExpense:${expenseId}`);
		const snapshot = this.groups.get(groupId);
		if (!snapshot) throw new ClientResponseError({ status: 404, response: {} });
		const current = snapshot.expenses.find((e) => e.id === expenseId);
		if (!current) {
			if (baseRev !== undefined && this.deletedIds.has(expenseId)) {
				throw new RemoteConflictError('deleted', null);
			}
			throw new ClientResponseError({ status: 404, response: {} });
		}
		if (current.deleted_at) throw new RemoteConflictError('deleted', structuredClone(current));
		if (baseRev !== undefined && baseRev !== current.rev) {
			throw new RemoteConflictError('stale', structuredClone(current));
		}
		const row = {
			...expenseRow(
				expenseId,
				groupId,
				values.paidBy,
				values.amount,
				values.paidFor.map((p) => p.participant),
				values.expenseDate
			),
			title: values.title,
			notes: values.notes ?? '',
			deleted_at: '',
			purge_at: '',
			rev: current.rev + 1
		};
		snapshot.expenses = snapshot.expenses.map((e) => (e.id === expenseId ? row : e));
		return { expense: structuredClone(row), documents: [] };
	}

	async deleteExpense(groupId: string, expenseId: string, baseRev?: number): Promise<void> {
		this.check(`deleteExpense:${expenseId}`);
		const snapshot = this.groups.get(groupId);
		if (!snapshot) throw new ClientResponseError({ status: 404, response: {} });
		const current = snapshot.expenses.find((e) => e.id === expenseId);
		if (!current) {
			if (this.deletedIds.has(expenseId)) return;
			throw new ClientResponseError({ status: 404, response: {} });
		}
		if (current.deleted_at) return;
		if (baseRev !== undefined && baseRev !== current.rev) {
			throw new RemoteConflictError('stale', structuredClone(current));
		}
		const row = {
			...current,
			deleted_at: FAKE_DELETED_AT,
			purge_at: FAKE_PURGE_AT,
			rev: current.rev + 1
		};
		snapshot.expenses = snapshot.expenses.map((e) => (e.id === expenseId ? row : e));
	}

	async restoreExpense(groupId: string, expenseId: string): Promise<ExpenseWrite> {
		this.check(`restoreExpense:${expenseId}`);
		const snapshot = this.groups.get(groupId);
		const current = snapshot?.expenses.find((e) => e.id === expenseId);
		if (!snapshot || !current) {
			const status = this.deletedIds.has(expenseId) ? 409 : 404;
			throw new ClientResponseError({ status, response: {} });
		}
		if (!current.deleted_at) return { expense: structuredClone(current), documents: [] };
		const row = { ...current, deleted_at: '', purge_at: '', rev: current.rev + 1 };
		snapshot.expenses = snapshot.expenses.map((e) => (e.id === expenseId ? row : e));
		return { expense: structuredClone(row), documents: [] };
	}

	/** Removes a soft-deleted expense for good, as the server's purge job does. */
	purge(groupId: string, expenseId: string) {
		const snapshot = this.groups.get(groupId);
		if (!snapshot) return;
		snapshot.expenses = snapshot.expenses.filter((e) => e.id !== expenseId);
		this.deletedIds.add(expenseId);
	}

	/** Pictures that reached the server, by id. */
	uploads = new Map<string, DocumentUpload>();
	/** What `loadRate` answers, by `date|base|quote`; a missing key is "no rate". */
	rates = new Map<string, RateEntry[]>();

	async uploadDocument(upload: DocumentUpload): Promise<void> {
		this.check(`uploadDocument:${upload.id}`);
		this.uploads.set(upload.id, upload);
	}

	/** The pictures `loadDocumentFile` can give, by `id` and `thumb` (or `original`). */
	files = new Map<string, Blob>();

	async loadDocumentFile(document: { id: string }, thumb?: string): Promise<Blob> {
		const key = `${document.id}|${thumb ?? 'original'}`;
		this.check(`loadDocumentFile:${key}`);
		const blob = this.files.get(key);
		if (!blob) throw new ClientResponseError({ status: 404, response: {} });
		return blob;
	}

	async loadRate(input: { date: string; base: string; quote: string }): Promise<RateEntry[]> {
		this.check(`loadRate:${input.date}|${input.base}|${input.quote}`);
		return structuredClone(this.rates.get(`${input.date}|${input.base}|${input.quote}`) ?? []);
	}

	async savePrefs(input: PrefsInput): Promise<PrefsRow> {
		this.check('savePrefs');
		const existing = this.prefs.find((p) => p.group === input.group);
		const row: PrefsRow = {
			id: existing?.id ?? `p${this.nextId++}`,
			user: 'u1',
			group: input.group,
			favorite: input.favorite ?? existing?.favorite ?? false,
			push_expenses_mine_off:
				input.push_expenses_mine_off ?? existing?.push_expenses_mine_off ?? false,
			push_expenses_others_off:
				input.push_expenses_others_off ?? existing?.push_expenses_others_off ?? false,
			push_reimbursements_mine_off:
				input.push_reimbursements_mine_off ?? existing?.push_reimbursements_mine_off ?? false,
			push_reimbursements_others_on:
				input.push_reimbursements_others_on ?? existing?.push_reimbursements_others_on ?? false,
			push_members_off: input.push_members_off ?? existing?.push_members_off ?? false,
			push_custom: input.push_custom ?? existing?.push_custom ?? false,
			category_suggestions_off:
				input.category_suggestions_off ?? existing?.category_suggestions_off ?? false,
			frequent_categories_off:
				input.frequent_categories_off ?? existing?.frequent_categories_off ?? false,
			default_splitting: input.default_splitting ?? existing?.default_splitting ?? null,
			created: STAMP,
			updated: STAMP
		};
		this.prefs = [...this.prefs.filter((p) => p !== existing), row];
		return structuredClone(row);
	}
}

function emptyDelta() {
	return { group: null, participants: [], expenses: [], series: [], documents: [], deleted: [] };
}

export class MemoryFlags {
	data = new Map<string, string>();
	getItem(key: string) {
		return this.data.get(key) ?? null;
	}
	setItem(key: string, value: string) {
		this.data.set(key, value);
	}
	removeItem(key: string) {
		this.data.delete(key);
	}
}

export async function until(condition: () => boolean, what = 'condition', timeout = 3000) {
	const started = Date.now();
	while (!condition()) {
		if (Date.now() - started > timeout) throw new Error(`Timed out waiting for ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}
