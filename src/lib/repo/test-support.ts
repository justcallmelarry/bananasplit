import { ClientResponseError } from 'pocketbase';
import { computeOwed } from '../splits/index.js';
import type {
	ExpenseRow,
	GroupRow,
	GroupSnapshot,
	OverviewSnapshot,
	ParticipantRow,
	PrefsRow
} from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import type { PrefsInput, RemoteSource } from './remote.js';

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
	/** Resolves a pending `loadGroup` call by hand when set. */
	gate: Promise<void> | null = null;

	constructor(userId = 'u1') {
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

	private check(call: string) {
		this.calls.push(call);
		if (!this.online) throw networkError();
	}

	async loadOverview(): Promise<OverviewSnapshot> {
		this.check('loadOverview');
		const all = [...this.groups.values()];
		return {
			groups: all.map((s) => s.group),
			participants: all.flatMap((s) => s.participants),
			prefs: this.prefs,
			categories: this.categories
		};
	}

	async loadGroup(groupId: string): Promise<GroupSnapshot | null> {
		this.check(`loadGroup:${groupId}`);
		await this.gate;
		return structuredClone(this.groups.get(groupId) ?? null);
	}

	async createExpense(
		groupId: string,
		values: ExpenseFormValues,
		clientId?: string
	): Promise<ExpenseRow> {
		this.check(`createExpense:${groupId}`);
		const id = clientId ?? `new${this.nextId++}`;
		const row = {
			...expenseRow(
				id,
				groupId,
				values.paidBy,
				values.amount,
				values.paidFor.map((p) => p.participant)
			),
			title: values.title
		};
		this.groups.get(groupId)!.expenses.push(row);
		return structuredClone(row);
	}

	async updateExpense(
		groupId: string,
		expenseId: string,
		values: ExpenseFormValues
	): Promise<ExpenseRow> {
		this.check(`updateExpense:${expenseId}`);
		const snapshot = this.groups.get(groupId)!;
		const row = {
			...expenseRow(
				expenseId,
				groupId,
				values.paidBy,
				values.amount,
				values.paidFor.map((p) => p.participant)
			),
			title: values.title,
			rev: 2
		};
		snapshot.expenses = snapshot.expenses.map((e) => (e.id === expenseId ? row : e));
		return structuredClone(row);
	}

	async deleteExpense(groupId: string, expenseId: string): Promise<void> {
		this.check(`deleteExpense:${expenseId}`);
		const snapshot = this.groups.get(groupId)!;
		snapshot.expenses = snapshot.expenses.filter((e) => e.id !== expenseId);
	}

	async savePrefs(input: PrefsInput): Promise<PrefsRow> {
		this.check('savePrefs');
		const existing = this.prefs.find((p) => p.group === input.group);
		const row: PrefsRow = {
			id: existing?.id ?? `p${this.nextId++}`,
			user: 'u1',
			group: input.group,
			favorite: input.favorite ?? existing?.favorite ?? false,
			default_splitting: input.default_splitting ?? existing?.default_splitting ?? null,
			created: STAMP,
			updated: STAMP
		};
		this.prefs = [...this.prefs.filter((p) => p !== existing), row];
		return structuredClone(row);
	}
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
