import { baseURL, PASSWORD, superuser } from './env.js';

type Json = Record<string, unknown>;

async function request<T>(
	path: string,
	init: { method?: string; token?: string; body?: Json } = {}
) {
	const response = await fetch(`${baseURL}${path}`, {
		method: init.method ?? 'GET',
		headers: {
			'content-type': 'application/json',
			...(init.token ? { authorization: init.token } : {})
		},
		body: init.body ? JSON.stringify(init.body) : undefined
	});
	const text = await response.text();
	if (!response.ok)
		throw new Error(`${init.method ?? 'GET'} ${path} -> ${response.status}: ${text}`);
	return (text ? JSON.parse(text) : null) as T;
}

let superuserToken: Promise<string> | null = null;
function adminToken() {
	superuserToken ??= request<{ token: string }>('/api/collections/_superusers/auth-with-password', {
		method: 'POST',
		body: { identity: superuser.email, password: superuser.password }
	}).then((auth) => auth.token);
	return superuserToken;
}

let counter = 0;
const run = Date.now().toString(36);
/** Unique across workers and runs, so parallel tests never share a name or an address. */
export const unique = (prefix: string) =>
	`${prefix}-${run}-${process.pid.toString(36)}-${(counter++).toString(36)}`;

export type TestUser = {
	id: string;
	name: string;
	email: string;
	password: string;
	token: string;
	record: Json;
};

/** A user created through the superuser API, verified unless `verified: false`. */
export async function createUser(
	options: { name?: string; verified?: boolean; password?: string } = {}
): Promise<TestUser> {
	const name = options.name ?? unique('Tester');
	const email = `${unique('user')}@e2e.test`;
	const password = options.password ?? PASSWORD;
	const created = await request<{ id: string }>('/api/collections/users/records', {
		method: 'POST',
		token: await adminToken(),
		body: { email, name, password, passwordConfirm: password, verified: options.verified ?? true }
	});
	return { ...(await signInApi(email, password)), id: created.id, name, email, password };
}

async function signInApi(email: string, password: string) {
	const auth = await request<{ token: string; record: Json }>(
		'/api/collections/users/auth-with-password',
		{ method: 'POST', body: { identity: email, password } }
	);
	return { token: auth.token, record: auth.record };
}

export type TestGroup = {
	id: string;
	name: string;
	inviteKey: string;
	participants: { id: string; name: string; user: string }[];
};

/** A group created through the API. `participants` are names; `me` indexes the owner's own. */
export async function createGroup(
	owner: TestUser,
	options: {
		name?: string;
		information?: string;
		participants?: string[];
		me?: number;
		currency?: { symbol: string; code: string };
	} = {}
): Promise<TestGroup> {
	const name = options.name ?? unique('Group');
	const names = options.participants ?? [owner.name, 'Guest'];
	const { id } = await request<{ id: string }>('/api/bananasplit/groups', {
		method: 'POST',
		token: owner.token,
		body: {
			name,
			information: options.information,
			currency: options.currency?.symbol ?? '€',
			currencyCode: options.currency?.code ?? 'EUR',
			participants: names.map((participant) => ({ name: participant })),
			me: options.me ?? 0
		}
	});
	const group = await request<{ invite_key: string }>(`/api/collections/groups/records/${id}`, {
		token: owner.token
	});
	return { id, name, inviteKey: group.invite_key, participants: await participantsOf(owner, id) };
}

/** Adds a guest through the participants route and returns its id. */
export async function addParticipant(user: TestUser, groupId: string, name: string) {
	const { id } = await request<{ id: string }>(`/api/bananasplit/groups/${groupId}/participants`, {
		method: 'POST',
		token: user.token,
		body: { name }
	});
	return id;
}

/** Removes a guest through the participants route. */
export async function removeParticipant(user: TestUser, groupId: string, participantId: string) {
	await request(`/api/bananasplit/groups/${groupId}/participants/${participantId}`, {
		method: 'DELETE',
		token: user.token
	});
}

/** The participants of a group the user can read. */
export async function participantsOf(
	user: TestUser,
	groupId: string
): Promise<TestGroup['participants']> {
	const rows = await request<{ items: TestGroup['participants'] }>(
		`/api/collections/participants/records?perPage=200&filter=${encodeURIComponent(`group="${groupId}"`)}`,
		{ token: user.token }
	);
	return rows.items;
}

type ExpenseOptions = {
	title?: string;
	amount?: number;
	paidBy: string;
	paidFor: string[];
	expenseDate?: string;
	notes?: string;
	/** A category key such as `food-and-drink.groceries`. */
	category?: string;
	recurrence?: {
		rule: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
		endDate?: string | null;
	};
	/** Spent in another currency: minor units of `currency`, and group currency per unit of it. */
	original?: { amount: number; currency: string; rate: number };
};

async function expenseBody(user: TestUser, options: ExpenseOptions) {
	const category = options.category ? await categoryId(user, options.category) : undefined;
	return {
		title: options.title ?? 'Dinner',
		amount: options.amount ?? 3000,
		expenseDate: options.expenseDate ?? '2026-01-01',
		notes: options.notes,
		category,
		originalAmount: options.original?.amount,
		originalCurrency: options.original?.currency,
		conversionRate: options.original?.rate,
		recurrence: options.recurrence,
		paidBy: options.paidBy,
		paidFor: options.paidFor.map((participant) => ({ participant, shares: 100 })),
		splitMode: 'EVENLY'
	};
}

/** Adds an expense paid and shared by the given participants, so they cannot be removed. */
export async function createExpense(user: TestUser, group: TestGroup, options: ExpenseOptions) {
	return request<{ id: string }>(`/api/bananasplit/groups/${group.id}/expenses`, {
		method: 'POST',
		token: user.token,
		body: await expenseBody(user, options)
	});
}

/** Replaces an expense with `options`, as an edit by `user`. */
export async function updateExpense(
	user: TestUser,
	group: TestGroup,
	expenseId: string,
	options: ExpenseOptions
) {
	return request<{ id: string }>(`/api/bananasplit/groups/${group.id}/expenses/${expenseId}`, {
		method: 'PUT',
		token: user.token,
		body: await expenseBody(user, options)
	});
}

/** The group record as the user sees it, or null when they cannot read it. */
export async function groupOf(user: TestUser, groupId: string) {
	try {
		return await request<{ owner: string; members: string[]; invite_key: string; name: string }>(
			`/api/collections/groups/records/${groupId}`,
			{ token: user.token }
		);
	} catch {
		return null;
	}
}

export type ServerExpense = {
	id: string;
	title: string;
	amount: number;
	paid_by: string;
	rev: number;
	category: string;
	notes: string;
	expense_date: string;
	series: string;
	original_amount: number;
	original_currency: string;
	conversion_rate: number;
	is_reimbursement: boolean;
	split_mode: string;
	deleted_at?: string;
	paidFor: { participant: string; shares: number; amount: number }[];
};

/**
 * The group's live expenses as the server holds them, with each participant's stored owed amount;
 * deleted ones (bananasplit#177) are left out.
 */
export async function serverExpenses(user: TestUser, groupId: string): Promise<ServerExpense[]> {
	return (await feedExpenses(user, groupId)).filter((e) => !e.deleted_at);
}

/** Soft-deleted expenses still waiting for their purge (bananasplit#177). */
export async function deletedServerExpenses(
	user: TestUser,
	groupId: string
): Promise<ServerExpense[]> {
	return (await feedExpenses(user, groupId)).filter((e) => e.deleted_at);
}

async function feedExpenses(user: TestUser, groupId: string): Promise<ServerExpense[]> {
	const feed = await request<{
		expenses: (Omit<ServerExpense, 'paidFor'> & {
			expand?: { expense_paid_for_via_expense?: ServerExpense['paidFor'] };
		})[];
	}>(`/api/bananasplit/groups/${groupId}/changes?limit=500`, { token: user.token });
	return feed.expenses.map(({ expand, ...expense }) => ({
		...expense,
		paidFor: expand?.expense_paid_for_via_expense ?? []
	}));
}

/** Joins `group` through its invite as a new participant called `name`. */
export async function joinGroup(user: TestUser, group: TestGroup, name: string) {
	return request<{ groupId: string }>(`/api/bananasplit/invite/${group.inviteKey}/join`, {
		method: 'POST',
		token: user.token,
		body: { newParticipantName: name }
	});
}

/** Joins `group` through its invite as the existing, unlinked participant `participantId`. */
export async function claimParticipant(user: TestUser, group: TestGroup, participantId: string) {
	return request<{ groupId: string }>(`/api/bananasplit/invite/${group.inviteKey}/join`, {
		method: 'POST',
		token: user.token,
		body: { participantId }
	});
}

/** The account as the server holds it, found by signing in with `password`; null when it cannot. */
export async function accountOf(email: string, password: string) {
	try {
		return (await signInApi(email, password)).record as {
			id: string;
			name: string;
			email: string;
			locale: string;
			date_short?: string;
			date_long?: string;
		};
	} catch {
		return null;
	}
}

/** The user as signed in now with `password`, for a test that changed it. */
export async function withPassword(user: TestUser, password: string): Promise<TestUser> {
	return { ...user, ...(await signInApi(user.email, password)), password };
}

/** Whether the group still exists, asked as the superuser. */
export async function groupExists(groupId: string) {
	try {
		await request(`/api/collections/groups/records/${groupId}`, { token: await adminToken() });
		return true;
	} catch {
		return false;
	}
}

/** Schedules the group's deletion as its owner. */
export async function scheduleDeletion(owner: TestUser, groupId: string) {
	return request<{ deleteAt: string }>(`/api/bananasplit/groups/${groupId}/delete`, {
		method: 'POST',
		token: owner.token
	});
}

const categoryIds = new Map<string, string>();

/** The id of the category with this key, such as `food-and-drink.groceries`. */
export async function categoryId(user: TestUser, key: string) {
	const cached = categoryIds.get(key);
	if (cached) return cached;
	const rows = await request<{ items: { id: string }[] }>(
		`/api/collections/categories/records?filter=${encodeURIComponent(`key="${key}"`)}`,
		{ token: user.token }
	);
	if (!rows.items[0]) throw new Error(`No category ${key}`);
	categoryIds.set(key, rows.items[0].id);
	return rows.items[0].id;
}

export async function deleteExpense(user: TestUser, group: TestGroup, expenseId: string) {
	await request(`/api/bananasplit/groups/${group.id}/expenses/${expenseId}`, {
		method: 'DELETE',
		token: user.token
	});
}

export type ServerDocument = {
	id: string;
	expense: string;
	file: string;
	width: number;
	height: number;
};

/** The documents of a group as the server holds them, attached or not. */
export async function serverDocuments(user: TestUser, groupId: string): Promise<ServerDocument[]> {
	const list = await request<{ items: ServerDocument[] }>(
		`/api/collections/expense_documents/records?perPage=200&filter=${encodeURIComponent(`group="${groupId}"`)}`,
		{ token: user.token }
	);
	return list.items;
}

/** Runs one of the server's cron jobs now, as the superuser (`POST /api/crons/{id}`). */
export async function runCron(id: string) {
	await request(`/api/crons/${id}`, { method: 'POST', token: await adminToken() });
}

/** Today in the e2e server's time zone (UTC, see compose.e2e.yaml) as `YYYY-MM-DD`, minus `days`. */
export function dateOffset(days: number): string {
	const date = new Date();
	date.setUTCDate(date.getUTCDate() - days);
	return date.toISOString().slice(0, 10);
}
