import { ClientResponseError } from 'pocketbase';
import { pb } from '../pocketbase.js';
import type { ExpenseFormValues } from '../schemas.js';
import type { ExpenseRow, GroupSnapshot, OverviewSnapshot, PrefsRow } from '../db/types.js';
import {
	activityRow,
	categoryRow,
	documentRow,
	expenseRow,
	groupRow,
	participantRow,
	prefsRow,
	seriesRow
} from './pb-rows.js';
import { expensePayload } from './pb-payload.js';
import type { PrefsInput, RemoteSource } from './remote.js';

/** How many of the newest activity entries each group keeps locally. */
export const ACTIVITY_LIMIT = 100;

/** Parallel requests to one collection must not cancel each other. */
const independent = { requestKey: null } as const;

const expensesPath = (groupId: string) => `/api/bananasplit/groups/${groupId}/expenses`;

/** Plain online implementation: whole-collection fetches and direct calls to the write routes. */
export class PocketBaseRemote implements RemoteSource {
	async loadOverview(): Promise<OverviewSnapshot> {
		const [groups, participants, prefs, categories] = await Promise.all([
			pb.collection('groups').getFullList(independent),
			pb.collection('participants').getFullList(independent),
			pb.collection('user_group_prefs').getFullList(independent),
			pb.collection('categories').getFullList({ ...independent, sort: 'sort_order' })
		]);
		return {
			groups: groups.map(groupRow),
			participants: participants.map(participantRow),
			prefs: prefs.map(prefsRow),
			categories: categories.map(categoryRow)
		};
	}

	async loadGroup(groupId: string): Promise<GroupSnapshot | null> {
		const inGroup = { ...independent, filter: pb.filter('group = {:id}', { id: groupId }) };
		try {
			const [group, participants, expenses, series, activities, documents] = await Promise.all([
				pb.collection('groups').getOne(groupId, independent),
				pb.collection('participants').getFullList(inGroup),
				pb.collection('expenses').getFullList({
					...inGroup,
					expand: 'expense_paid_for_via_expense',
					sort: '-expense_date,-created'
				}),
				pb.collection('recurring_series').getFullList(inGroup),
				pb
					.collection('activities')
					.getList(1, ACTIVITY_LIMIT, { ...inGroup, sort: '-time', skipTotal: true }),
				pb.collection('expense_documents').getFullList(inGroup)
			]);
			return {
				group: groupRow(group),
				participants: participants.map(participantRow),
				expenses: expenses.map(expenseRow),
				series: series.map(seriesRow),
				activities: activities.items.map(activityRow),
				documents: documents.map(documentRow)
			};
		} catch (err) {
			if (err instanceof ClientResponseError && (err.status === 404 || err.status === 403)) {
				return null;
			}
			throw err;
		}
	}

	async createExpense(groupId: string, values: ExpenseFormValues, id: string): Promise<ExpenseRow> {
		const record = await pb.send(expensesPath(groupId), {
			method: 'POST',
			body: expensePayload(values, id)
		});
		return expenseRow(record);
	}

	async updateExpense(
		groupId: string,
		expenseId: string,
		values: ExpenseFormValues
	): Promise<ExpenseRow> {
		const record = await pb.send(`${expensesPath(groupId)}/${expenseId}`, {
			method: 'PUT',
			body: expensePayload(values)
		});
		return expenseRow(record);
	}

	async deleteExpense(groupId: string, expenseId: string): Promise<void> {
		await pb.send(`${expensesPath(groupId)}/${expenseId}`, { method: 'DELETE' });
	}

	async savePrefs({ id, group, ...patch }: PrefsInput): Promise<PrefsRow> {
		const users = pb.collection('user_group_prefs');
		const record = id
			? await users.update(id, patch)
			: await users.create({ ...patch, group, user: pb.authStore.record?.id });
		return prefsRow(record);
	}
}
