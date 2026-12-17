import PocketBase, { ClientResponseError, type RecordModel } from 'pocketbase';
import type { ExpenseFormValues } from '../schemas.js';
import type {
	ActivityRow,
	ExpenseRow,
	OverviewSnapshot,
	PrefsRow,
	RateEntry
} from '../db/types.js';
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
import { documentUrl } from '../api/documents.js';
import { uploadProblemOf } from '../documents/upload-problem.js';
import { errorStatus, isNetworkError, pbFieldCodes } from '../pb-errors.js';
import { expensePayload } from './pb-payload.js';
import {
	ACTIVITY_LIMIT,
	RemoteConflictError,
	type ActivityCursor,
	RemoteUploadError,
	type DocumentUpload,
	type ExpenseWrite,
	type GroupChanges,
	type PrefsInput,
	type RemoteSource
} from './remote.js';

/** Rows per feed page. */
export const FEED_PAGE_SIZE = 200;

function written(record: Parameters<typeof expenseRow>[0]): ExpenseWrite {
	return {
		expense: expenseRow(record),
		documents: (record.expand?.expense_documents_via_expense ?? []).map(documentRow)
	};
}

/** Parallel requests to one collection must not cancel each other. */
const independent = { requestKey: null } as const;

const SUMMARY_PATH = '/api/bananasplit/groups/summary';
const BALANCES_PATH = '/api/bananasplit/balances/me';
const groupPath = (groupId: string) => `/api/bananasplit/groups/${groupId}`;
const expensesPath = (groupId: string) => `${groupPath(groupId)}/expenses`;

/** A 409 from an expense route as a `RemoteConflictError`; anything else as it was. */
function asConflict(err: unknown): unknown {
	if (!(err instanceof ClientResponseError) || err.status !== 409) return err;
	const data = err.response?.data ?? {};
	const code = (field: string) => (data[field] as { code?: string } | undefined)?.code;
	if (code('baseRev') === 'stale') {
		const current = err.response?.current as RecordModel | undefined;
		return current
			? new RemoteConflictError('stale', expenseRow(current), written(current).documents)
			: new RemoteConflictError('stale', null);
	}
	if (code('expense') === 'deleted' || code('id') === 'deleted') {
		const current = err.response?.current as RecordModel | undefined;
		return current
			? new RemoteConflictError('deleted', expenseRow(current), written(current).documents)
			: new RemoteConflictError('deleted', null);
	}
	if (code('id') === 'taken') return new RemoteConflictError('taken', null);
	return err;
}

type FeedPage = {
	cursor: string;
	hasMore: boolean;
	resyncRequired: boolean;
	group: RecordModel | null;
	participants: RecordModel[];
	expenses: RecordModel[];
	series: RecordModel[];
	deleted: { collection: string; id: string }[];
};

/** The online implementation: the change feed for group data and the expense routes for writes. */
export class PocketBaseRemote implements RemoteSource {
	constructor(private readonly pb: PocketBase) {}

	async loadOverview(): Promise<OverviewSnapshot> {
		const { pb } = this;
		const [groups, participants, prefs, categories, summary, balances] = await Promise.all([
			pb.collection('groups').getFullList(independent),
			pb.collection('participants').getFullList(independent),
			pb.collection('user_group_prefs').getFullList(independent),
			pb.collection('categories').getFullList({ ...independent, sort: 'sort_order' }),
			pb.send<{ groups: { id: string; lastExpenseDate: string }[] }>(SUMMARY_PATH, independent),
			pb.send<{ groups: { groupId: string; balance: number }[] }>(BALANCES_PATH, independent)
		]);
		const balanceOf = new Map(balances.groups.map((g) => [g.groupId, g.balance]));
		return {
			groups: groups.map(groupRow),
			participants: participants.map(participantRow),
			prefs: prefs.map(prefsRow),
			categories: categories.map(categoryRow),
			summaries: summary.groups.map(({ id, lastExpenseDate }) => ({
				group: id,
				last_expense_date: lastExpenseDate,
				balance: balanceOf.get(id)
			}))
		};
	}

	async pullChanges(groupId: string, cursor: string): Promise<GroupChanges | null> {
		let page: FeedPage;
		try {
			page = await this.pb.send<FeedPage>(`${groupPath(groupId)}/changes`, {
				query: { cursor, limit: FEED_PAGE_SIZE },
				requestKey: null
			});
		} catch (err) {
			if (err instanceof ClientResponseError && (err.status === 404 || err.status === 403)) {
				return null;
			}
			throw err;
		}
		return {
			cursor: page.cursor,
			hasMore: page.hasMore,
			resyncRequired: page.resyncRequired,
			group: page.group ? groupRow(page.group) : null,
			participants: page.participants.map(participantRow),
			expenses: page.expenses.map(expenseRow),
			series: page.series.map(seriesRow),
			documents: page.expenses.flatMap((e) =>
				(e.expand?.expense_documents_via_expense ?? []).map(documentRow)
			),
			deleted: page.deleted.map(({ collection, id }) => ({ collection, id }))
		};
	}

	async loadActivities(groupId: string): Promise<ActivityRow[]> {
		const activities = await this.pb.collection('activities').getList(1, ACTIVITY_LIMIT, {
			...independent,
			filter: this.pb.filter('group = {:id}', { id: groupId }),
			sort: '-time,-id',
			skipTotal: true
		});
		return activities.items.map(activityRow);
	}

	async loadExpenseActivities(groupId: string, expenseId: string): Promise<ActivityRow[]> {
		const activities = await this.pb.collection('activities').getFullList({
			...independent,
			filter: this.pb.filter('group = {:group} && expense = {:expense}', {
				group: groupId,
				expense: expenseId
			}),
			sort: '-time,-id'
		});
		return activities.map(activityRow);
	}

	async loadActivitiesBefore(
		groupId: string,
		cursor: ActivityCursor,
		limit = ACTIVITY_LIMIT
	): Promise<ActivityRow[]> {
		const activities = await this.pb.collection('activities').getList(1, limit, {
			...independent,
			filter: this.pb.filter(
				'group = {:group} && (time < {:time} || (time = {:time} && id < {:id}))',
				{ group: groupId, time: cursor.time, id: cursor.id }
			),
			sort: '-time,-id',
			skipTotal: true
		});
		return activities.items.map(activityRow);
	}

	async createExpense(
		groupId: string,
		values: ExpenseFormValues,
		id: string
	): Promise<ExpenseWrite> {
		try {
			const record = await this.pb.send(expensesPath(groupId), {
				method: 'POST',
				body: expensePayload(values, id),
				...independent
			});
			return written(record);
		} catch (err) {
			throw asConflict(err);
		}
	}

	async updateExpense(
		groupId: string,
		expenseId: string,
		values: ExpenseFormValues,
		baseRev?: number
	): Promise<ExpenseWrite> {
		try {
			const record = await this.pb.send(`${expensesPath(groupId)}/${expenseId}`, {
				method: 'PUT',
				body: expensePayload(values, undefined, baseRev),
				...independent
			});
			return written(record);
		} catch (err) {
			throw asConflict(err);
		}
	}

	async deleteExpense(groupId: string, expenseId: string, baseRev?: number): Promise<void> {
		try {
			await this.pb.send(`${expensesPath(groupId)}/${expenseId}`, {
				method: 'DELETE',
				query: baseRev === undefined ? {} : { baseRev },
				...independent
			});
		} catch (err) {
			throw asConflict(err);
		}
	}

	async restoreExpense(groupId: string, expenseId: string): Promise<ExpenseWrite> {
		const record = await this.pb.send(`${expensesPath(groupId)}/${expenseId}/restore`, {
			method: 'POST',
			...independent
		});
		return written(record);
	}

	async uploadDocument({ id, group, file, name, width, height }: DocumentUpload): Promise<void> {
		const body = new FormData();
		body.set('id', id);
		body.set('group', group);
		body.set('file', file, name);
		if (width && height) {
			body.set('width', String(width));
			body.set('height', String(height));
		}
		try {
			await this.pb.collection('expense_documents').create(body, independent);
		} catch (err) {
			// A first attempt that reached the server before the connection dropped.
			if (pbFieldCodes(err).id) return;
			const status = errorStatus(err);
			if (!isNetworkError(err) && (status === 400 || status === 403)) {
				throw new RemoteUploadError(uploadProblemOf(err));
			}
			throw err;
		}
	}

	async loadDocumentFile(document: { id: string; file: string }, thumb?: string): Promise<Blob> {
		let response = await fetch(await documentUrl(document, { thumb }));
		if (response.status === 401 || response.status === 403 || response.status === 404) {
			response = await fetch(await documentUrl(document, { thumb, refreshToken: true }));
		}
		if (!response.ok) throw new ClientResponseError({ url: response.url, status: response.status });
		return response.blob();
	}

	loadRate(input: { date: string; base: string; quote: string }): Promise<RateEntry[]> {
		return this.pb.send<RateEntry[]>(`/api/bananasplit/rates?${new URLSearchParams(input)}`, {
			method: 'GET',
			requestKey: 'bananasplit:rate'
		});
	}

	async savePrefs({ id, group, ...patch }: PrefsInput): Promise<PrefsRow> {
		const prefs = this.pb.collection('user_group_prefs');
		// Another device may have created the row since this one last synced; the list rule only
		// shows the user's own rows.
		const existingId =
			id ??
			(
				await prefs.getList(1, 1, {
					...independent,
					filter: this.pb.filter('group = {:group}', { group }),
					skipTotal: true
				})
			).items[0]?.id;
		const record = existingId
			? await prefs.update(existingId, patch)
			: await prefs.create({ ...patch, group, user: this.pb.authStore.record?.id });
		return prefsRow(record);
	}
}
