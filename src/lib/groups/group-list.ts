import type { GroupRow, ParticipantRow, SummaryRow } from '../db/types.js';

export type GroupCard = {
	id: string;
	name: string;
	participantCount: number;
	/** `YYYY-MM-DD` of the latest expense, `''` when there is none. */
	lastExpenseDate: string;
	favorite: boolean;
	isOwner: boolean;
	inviteKey: string;
};

/** A group waiting for its deletion date; the owner can still restore it. */
export type ScheduledGroup = { id: string; name: string; deleteAt: string; isOwner: boolean };

export type GroupListInput = {
	userId: string;
	groups: readonly GroupRow[];
	participants: readonly Pick<ParticipantRow, 'group'>[];
	favoriteIds: ReadonlySet<string>;
	/** The server's latest expense date per group, from the groups summary. */
	summaries: readonly SummaryRow[];
	/** The latest expense date among the expenses the mirror holds, by group. */
	localLastExpense: ReadonlyMap<string, string>;
};

/** The day a group last had something happen: its latest expense, else the day it was created. */
const activityDate = (card: GroupCard, created: string) =>
	card.lastExpenseDate || created.slice(0, 10);

/**
 * The cards of the groups list: favourites first, then the most recently active. Groups scheduled
 * for deletion are left out (see `buildScheduledGroups`). Dates are compared as `YYYY-MM-DD` text, which orders correctly.
 */
export function buildGroupCards(input: GroupListInput): GroupCard[] {
	const counts = new Map<string, number>();
	for (const { group } of input.participants) counts.set(group, (counts.get(group) ?? 0) + 1);
	const summarised = new Map(input.summaries.map((s) => [s.group, s.last_expense_date]));

	const entries = input.groups
		.filter((group) => !group.delete_at)
		.map((group) => {
			const card: GroupCard = {
				id: group.id,
				name: group.name,
				participantCount: counts.get(group.id) ?? 0,
				lastExpenseDate: latest(summarised.get(group.id), input.localLastExpense.get(group.id)),
				favorite: input.favoriteIds.has(group.id),
				isOwner: group.owner === input.userId,
				inviteKey: group.invite_key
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
