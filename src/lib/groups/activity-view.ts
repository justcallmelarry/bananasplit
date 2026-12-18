import type { ActivityRow, ExpenseRow, ParticipantRow, SeriesRow } from '../db/types.js';
import { formatLongDate, todayDateOnly, type DateFormat } from '../format.js';
import { m, type MessageKey } from '../i18n/index.svelte.js';
import type { ActivityType } from '../types.js';
import { withLiveNames, type ExpenseChange } from './expense-changes.js';
import { cadenceOf, cadenceText } from './recurring-list.js';

export type ActivityEntry = {
	id: string;
	type: ActivityType;
	time: Date;
	/** The acting participant's name; null for the system and for someone who is gone. */
	actor: string | null;
	/** Written by the recurring job (an occurrence, or a series reaching its end), so nobody acted. */
	automatic: boolean;
	/** The expense title or group name the entry was about, as it was then. */
	title: string;
	/** The other person in a member event. */
	person: string;
	/** Set only while the expense still exists. */
	expenseId: string | null;
	/** The number of the one expense the entry is about, also once it is deleted; else null. */
	expenseNumber: number | null;
	/** Set only while the series still exists. */
	seriesId: string | null;
	cadence: string | null;
	data: string;
	/** What an expense edit changed; empty for other entries and for edits from before it was kept. */
	changes: ExpenseChange[];
};

/** What the sentence of each type says; every message takes the same few arguments. */
const SENTENCES: Record<ActivityType, MessageKey> = {
	UPDATE_GROUP: 'ActivityPage.sentences.UPDATE_GROUP',
	CREATE_EXPENSE: 'ActivityPage.sentences.CREATE_EXPENSE',
	UPDATE_EXPENSE: 'ActivityPage.sentences.UPDATE_EXPENSE',
	DELETE_EXPENSE: 'ActivityPage.sentences.DELETE_EXPENSE',
	SCHEDULE_GROUP_DELETION: 'ActivityPage.sentences.SCHEDULE_GROUP_DELETION',
	RESTORE_GROUP: 'ActivityPage.sentences.RESTORE_GROUP',
	RECURRING_CREATED: 'ActivityPage.sentences.RECURRING_CREATED',
	RECURRING_OCCURRENCE: 'ActivityPage.sentences.RECURRING_OCCURRENCE',
	RECURRING_UPDATED: 'ActivityPage.sentences.RECURRING_UPDATED',
	RECURRING_PAUSED: 'ActivityPage.sentences.RECURRING_PAUSED',
	RECURRING_RESUMED: 'ActivityPage.sentences.RECURRING_RESUMED',
	RECURRING_ENDED: 'ActivityPage.sentences.RECURRING_ENDED',
	EXPENSES_BATCH_CREATED: 'ActivityPage.sentences.EXPENSES_BATCH_CREATED',
	MEMBER_JOINED: 'ActivityPage.sentences.MEMBER_JOINED',
	MEMBER_LEFT: 'ActivityPage.sentences.MEMBER_LEFT',
	MEMBER_REMOVED: 'ActivityPage.sentences.MEMBER_REMOVED',
	OWNERSHIP_TRANSFERRED: 'ActivityPage.sentences.OWNERSHIP_TRANSFERRED',
	PARTICIPANT_LINKED: 'ActivityPage.sentences.PARTICIPANT_LINKED',
	PARTICIPANT_UNLINKED: 'ActivityPage.sentences.PARTICIPANT_UNLINKED',
	INVITE_REGENERATED: 'ActivityPage.sentences.INVITE_REGENERATED',
	ARCHIVE_GROUP: 'ActivityPage.sentences.ARCHIVE_GROUP',
	UNARCHIVE_GROUP: 'ActivityPage.sentences.UNARCHIVE_GROUP',
	RESTORE_EXPENSE: 'ActivityPage.sentences.RESTORE_EXPENSE'
};

const PERSON_TYPES: readonly ActivityType[] = [
	'MEMBER_REMOVED',
	'OWNERSHIP_TRANSFERRED',
	'PARTICIPANT_LINKED',
	'PARTICIPANT_UNLINKED'
];

/** Entries about one expense, whose number tells same-titled expenses apart (bananasplit#176). */
const NUMBERED_TYPES: readonly ActivityType[] = [
	'CREATE_EXPENSE',
	'UPDATE_EXPENSE',
	'DELETE_EXPENSE',
	'RESTORE_EXPENSE',
	'RECURRING_CREATED',
	'RECURRING_OCCURRENCE'
];

/** Types the recurring job writes without a user (bananasplit#39 and bananasplit#164). */
const AUTOMATIC_TYPES: readonly ActivityType[] = ['RECURRING_OCCURRENCE', 'RECURRING_ENDED'];

/** Types whose sentence reads differently when the actor did it to their own participant. */
const SELF_SENTENCES: Partial<Record<ActivityType, MessageKey>> = {
	PARTICIPANT_LINKED: 'ActivityPage.sentences.PARTICIPANT_LINKED_SELF',
	PARTICIPANT_UNLINKED: 'ActivityPage.sentences.PARTICIPANT_UNLINKED_SELF'
};

/** PocketBase writes `2026-12-11 15:23:00.123Z`. */
export const activityTime = (time: string) => new Date(time.replace(' ', 'T'));

export function buildActivityEntries(input: {
	activities: readonly ActivityRow[];
	participants: readonly Pick<ParticipantRow, 'id' | 'name'>[];
	expenses: readonly Pick<ExpenseRow, 'id' | 'expense_date'>[];
	series: readonly SeriesRow[];
}): ActivityEntry[] {
	const names = new Map(
		input.participants.map((participant) => [participant.id, participant.name])
	);
	const expenses = new Map(input.expenses.map((expense) => [expense.id, expense]));
	const series = new Map(input.series.map((row) => [row.id, row]));

	return input.activities.map((row) => {
		const found = row.series ? series.get(row.series) : undefined;
		const lastDate = found ? (expenses.get(found.last_expense)?.expense_date ?? '') : '';
		const live = row.participant ? names.get(row.participant) : undefined;
		const actor = live ?? (row.actor_name || null);
		const person = PERSON_TYPES.includes(row.activity_type) ? row.data : '';
		return {
			id: row.id,
			type: row.activity_type,
			time: activityTime(row.time),
			actor,
			automatic: AUTOMATIC_TYPES.includes(row.activity_type) && !row.user && !row.participant,
			title: person ? '' : row.data,
			person,
			expenseId: row.expense && expenses.has(row.expense) ? row.expense : null,
			expenseNumber:
				NUMBERED_TYPES.includes(row.activity_type) && row.expense_number
					? row.expense_number
					: null,
			seriesId: found ? found.id : null,
			cadence:
				found && row.activity_type === 'RECURRING_CREATED'
					? cadenceText(cadenceOf(found, lastDate))
					: null,
			data: row.data,
			changes: withLiveNames(row.changes ?? [], names)
		};
	});
}

export type SentencePart = { kind: 'text' | 'actor' | 'title' | 'person'; text: string };

const OPEN = '\uE000';
const CLOSE = '\uE001';
const TOKEN = new RegExp(`${OPEN}(actor|title|person)${CLOSE}`);

/**
 * The entry as a sentence in parts, so the caller can bold the people and link the title wherever
 * the language puts them. The message gets markers for names, which are split back out of the
 * result, so a title can never be taken for markup.
 */
export function activitySentence(entry: ActivityEntry, format: DateFormat): SentencePart[] {
	const marker = (name: string) => `${OPEN}${name}${CLOSE}`;
	const scheduled =
		entry.type === 'SCHEDULE_GROUP_DELETION' ? deletionDate(entry.data, format) : '';
	const batch = entry.type === 'EXPENSES_BATCH_CREATED' ? batchOf(entry.data) : null;
	const key =
		entry.type === 'SCHEDULE_GROUP_DELETION' && scheduled
			? 'ActivityPage.sentences.SCHEDULE_GROUP_DELETION_ON'
			: entry.type === 'EXPENSES_BATCH_CREATED' && batch === null
				? 'ActivityPage.sentences.unknown'
				: entry.type === 'RECURRING_ENDED' && entry.automatic
					? 'ActivityPage.sentences.RECURRING_ENDED_AUTO'
					: entry.actor !== null && entry.actor === entry.person && SELF_SENTENCES[entry.type]
						? SELF_SENTENCES[entry.type]!
						: (SENTENCES[entry.type] ?? 'ActivityPage.sentences.unknown');
	const text = m(key, {
		actor: marker('actor'),
		title: marker('title'),
		person: marker('person'),
		date: scheduled,
		count: batch?.created ?? 0,
		source: batch?.source ?? ''
	});
	const values = {
		actor: entry.actor ?? m('ActivityPage.someone'),
		title: entry.title,
		person: entry.person
	};
	return text
		.split(TOKEN)
		.map((piece, index): SentencePart => {
			if (index % 2 === 0) return { kind: 'text', text: piece };
			const kind = piece as 'actor' | 'title' | 'person';
			return { kind, text: values[kind] };
		})
		.filter((part) => part.text !== '');
}

/** The outcome of an import, which the log keeps as JSON in `data`. */
function batchOf(data: string): { created: number; source: string } | null {
	try {
		const parsed: unknown = JSON.parse(data);
		if (typeof parsed !== 'object' || parsed === null) return null;
		const { created, source } = parsed as Record<string, unknown>;
		if (typeof created !== 'number' || typeof source !== 'string') return null;
		return { created, source: SOURCE_NAMES[source] ?? source };
	} catch {
		return null;
	}
}

const SOURCE_NAMES: Record<string, string> = { spliit: 'Spliit' };

function deletionDate(data: string, format: DateFormat): string {
	const date = activityTime(data);
	return Number.isNaN(date.getTime()) ? '' : formatLongDate(todayDateOnly(date), format);
}
