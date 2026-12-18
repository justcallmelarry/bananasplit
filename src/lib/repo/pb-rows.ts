import type { RecordModel } from 'pocketbase';
import type {
	ActivityRow,
	CategoryRow,
	DocumentRow,
	ExpenseRow,
	GroupRow,
	PaidForRow,
	ParticipantRow,
	PrefsRow,
	SeriesRow
} from '../db/types.js';

/** Picks the stored fields of a PocketBase record; everything else (`expand`, ids) is dropped. */

export const groupRow = (r: RecordModel): GroupRow => ({
	id: r.id,
	name: r.name,
	information: r.information ?? '',
	currency: r.currency,
	currency_code: r.currency_code ?? '',
	owner: r.owner,
	members: r.members ?? [],
	invite_key: r.invite_key ?? '',
	delete_at: r.delete_at ?? '',
	archived_at: r.archived_at ?? '',
	hidden_categories: r.hidden_categories ?? [],
	pairwise_debts: r.pairwise_debts ?? false,
	rev: r.rev ?? 0,
	created: r.created,
	updated: r.updated
});

export const participantRow = (r: RecordModel): ParticipantRow => ({
	id: r.id,
	group: r.group,
	name: r.name,
	user: r.user ?? '',
	inactive: r.inactive === true,
	rev: r.rev ?? 0,
	created: r.created,
	updated: r.updated
});

export const categoryRow = (r: RecordModel): CategoryRow => ({
	id: r.id,
	key: r.key,
	grouping: r.grouping,
	name: r.name,
	sort_order: r.sort_order,
	spliit_id: r.spliit_id
});

export const expenseRow = (r: RecordModel): ExpenseRow => {
	const rows: RecordModel[] = r.expand?.expense_paid_for_via_expense ?? [];
	const paid_for: PaidForRow[] = rows.map(({ participant, shares, amount }) => ({
		participant,
		shares,
		amount
	}));
	return {
		id: r.id,
		group: r.group,
		expense_date: r.expense_date,
		title: r.title,
		number: r.number ?? 0,
		category: r.category ?? '',
		amount: r.amount,
		original_amount: r.original_amount ?? 0,
		original_currency: r.original_currency ?? '',
		conversion_rate: r.conversion_rate ?? 0,
		paid_by: r.paid_by,
		is_reimbursement: r.is_reimbursement === true,
		split_mode: r.split_mode,
		notes: r.notes ?? '',
		recurrence_rule: r.recurrence_rule,
		series: r.series ?? '',
		created_by: r.created_by ?? '',
		rev: r.rev ?? 0,
		external_source: r.external_source ?? '',
		external_id: r.external_id ?? '',
		deleted_at: r.deleted_at ?? '',
		purge_at: r.purge_at ?? '',
		created: r.created,
		updated: r.updated,
		paid_for
	};
};

export const seriesRow = (r: RecordModel): SeriesRow => ({
	id: r.id,
	group: r.group,
	rule: r.rule,
	anchor_day: r.anchor_day ?? 0,
	next_date: r.next_date ?? '',
	status: r.status,
	last_expense: r.last_expense ?? '',
	occurrences: r.occurrences ?? 0,
	created_by: r.created_by ?? '',
	ended_at: r.ended_at ?? '',
	end_date: r.end_date ?? '',
	rev: r.rev ?? 0,
	created: r.created,
	updated: r.updated
});

export const activityRow = (r: RecordModel): ActivityRow => ({
	id: r.id,
	group: r.group,
	user: r.user ?? '',
	time: r.time,
	activity_type: r.activity_type,
	participant: r.participant ?? '',
	actor_name: r.actor_name ?? '',
	expense: r.expense ?? '',
	expense_number: r.expense_number ?? 0,
	series: r.series ?? '',
	data: r.data ?? '',
	changes: Array.isArray(r.changes) ? r.changes : null
});

export const prefsRow = (r: RecordModel): PrefsRow => ({
	id: r.id,
	user: r.user,
	group: r.group,
	favorite: r.favorite === true,
	push_expenses_mine_off: r.push_expenses_mine_off === true,
	push_expenses_others_off: r.push_expenses_others_off === true,
	push_reimbursements_mine_off: r.push_reimbursements_mine_off === true,
	push_reimbursements_others_on: r.push_reimbursements_others_on === true,
	push_members_off: r.push_members_off === true,
	push_custom: r.push_custom === true,
	category_suggestions_off: r.category_suggestions_off === true,
	frequent_categories_off: r.frequent_categories_off === true,
	default_splitting:
		r.default_splitting && typeof r.default_splitting === 'object' ? r.default_splitting : null,
	created: r.created,
	updated: r.updated
});

export const documentRow = (r: RecordModel): DocumentRow => ({
	id: r.id,
	group: r.group,
	expense: r.expense ?? '',
	file: r.file,
	width: r.width ?? 0,
	height: r.height ?? 0,
	created: r.created,
	updated: r.updated
});
