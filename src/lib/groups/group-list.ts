import { getCurrencyFromGroup, type Currency } from '../currency.js';
import type { GroupRow, ParticipantRow, SummaryRow } from '../db/types.js';

/** What the user owes or is owed in one group, in the group's own currency. */
export type CardBalance = {
	/** Minor units; positive when the user is owed money. */
	amount: number;
	currency: Currency;
};

export type GroupCard = {
	id: string;
	name: string;
	participantCount: number;
	/** `YYYY-MM-DD` of the latest expense, `''` when there is none. */
	lastExpenseDate: string;
	favorite: boolean;
	isOwner: boolean;
	inviteKey: string;
	/** Null when the user has no participant in the group or the balance is not known yet. */
	balance: CardBalance | null;
};

/** A group waiting for its deletion date; the owner can still restore it. */
export type ScheduledGroup = { id: string; name: string; deleteAt: string; isOwner: boolean };

export type GroupListInput = {
	userId: string;
	groups: readonly GroupRow[];
	participants: readonly Pick<ParticipantRow, 'group' | 'user'>[];
	favoriteIds: ReadonlySet<string>;
	/** The server's latest expense date and balance per group, from the groups summary. */
	summaries: readonly SummaryRow[];
	/** Balances computed from the expenses on this device, by group; they win over the server's. */
	localBalances: ReadonlyMap<string, number>;
	/** The latest expense date among the expenses the mirror holds, by group. */
	localLastExpense: ReadonlyMap<string, string>;
};

/** The day a group last had something happen: its latest expense, else the day it was created. */
const activityDate = (card: GroupCard, created: string) =>
	card.lastExpenseDate || created.slice(0, 10);

/**
 * The cards of the groups list: favourites first, then the most recently active. Groups scheduled
 * for deletion and archived ones are left out (see `buildScheduledGroups`, `buildArchivedGroups`). Dates are compared as `YYYY-MM-DD` text, which orders correctly.
 */
export function buildGroupCards(input: GroupListInput): GroupCard[] {
	const counts = new Map<string, number>();
	for (const { group } of input.participants) counts.set(group, (counts.get(group) ?? 0) + 1);
	const summarised = new Map(input.summaries.map((s) => [s.group, s.last_expense_date]));
	const serverBalance = new Map(input.summaries.map((s) => [s.group, s.balance]));
	const linked = new Set(
		input.participants.filter((p) => p.user === input.userId).map((p) => p.group)
	);

	const entries = input.groups
		.filter((group) => !group.delete_at && !group.archived_at)
		.map((group) => {
			const card: GroupCard = {
				id: group.id,
				name: group.name,
				participantCount: counts.get(group.id) ?? 0,
				lastExpenseDate: latest(summarised.get(group.id), input.localLastExpense.get(group.id)),
				favorite: input.favoriteIds.has(group.id),
				isOwner: group.owner === input.userId,
				inviteKey: group.invite_key,
				balance: cardBalance(
					group,
					linked.has(group.id),
					input.localBalances.get(group.id) ?? serverBalance.get(group.id)
				)
			};
			return { card, activity: activityDate(card, group.created) };
		});

	entries.sort(
		(a, b) =>
			Number(b.card.favorite) - Number(a.card.favorite) ||
			b.activity.localeCompare(a.activity) ||
			a.card.name.localeCompare(b.card.name) ||
			a.card.id.localeCompare(b.card.id)
	);
	return entries.map((entry) => entry.card);
}

function cardBalance(
	group: GroupRow,
	linked: boolean,
	amount: number | null | undefined
): CardBalance | null {
	if (!linked || amount === undefined || amount === null) return null;
	return { amount, currency: getCurrencyFromGroup(group) };
}

function latest(...dates: (string | undefined)[]): string {
	return dates.reduce<string>((best, date) => (date && date > best ? date : best), '');
}

export const inviteUrl = (origin: string, inviteKey: string) => `${origin}/invite/${inviteKey}`;

/** The groups scheduled for deletion, soonest first. */
export function buildScheduledGroups(
	groups: readonly GroupRow[],
	userId: string
): ScheduledGroup[] {
	return groups
		.filter((group) => group.delete_at)
		.map((group) => ({
			id: group.id,
			name: group.name,
			deleteAt: group.delete_at,
			isOwner: group.owner === userId
		}))
		.sort(
			(a, b) =>
				a.deleteAt.localeCompare(b.deleteAt) ||
				a.name.localeCompare(b.name) ||
				a.id.localeCompare(b.id)
		);
}

/** An archived group, as the collapsed section of the groups list shows it. */
export type ArchivedGroup = {
	id: string;
	name: string;
	/** `YYYY-MM-DD HH:MM:SS.mmmZ`. */
	archivedAt: string;
	isOwner: boolean;
};

/**
 * The archived groups, the most recently archived first. A group scheduled for deletion is listed
 * as that, not here. Favourites do not matter: an archived favourite is only listed here.
 */
export function buildArchivedGroups(groups: readonly GroupRow[], userId: string): ArchivedGroup[] {
	return groups
		.filter((group) => group.archived_at && !group.delete_at)
		.map((group) => ({
			id: group.id,
			name: group.name,
			archivedAt: group.archived_at,
			isOwner: group.owner === userId
		}))
		.sort(
			(a, b) =>
				b.archivedAt.localeCompare(a.archivedAt) ||
				a.name.localeCompare(b.name) ||
				a.id.localeCompare(b.id)
		);
}
