import { describe, expect, it } from 'vitest';
import type { ActivityRow, SeriesRow } from '../db/types.js';
import type { DateFormat } from '../format.js';
import { ACTIVITY_TYPES } from '../types.js';
import { activitySentence, activityTime, buildActivityEntries } from './activity-view.js';

const EN_US: DateFormat = { formatLocale: 'en-US', dateShort: '', dateLong: '' };

const activity = (fields: Partial<ActivityRow>): ActivityRow => ({
	id: 'a1',
	group: 'g1',
	user: 'u1',
	time: '2026-12-11 15:23:00.123Z',
	activity_type: 'CREATE_EXPENSE',
	participant: 'p1',
	actor_name: '',
	expense: '',
	series: '',
	data: '',
	...fields
});

const participants = [
	{ id: 'p1', name: 'Mia' },
	{ id: 'p2', name: 'Gus' }
];

const series: SeriesRow = {
	id: 's1',
	group: 'g1',
	rule: 'MONTHLY',
	anchor_day: 5,
	next_date: '2026-03-05',
	status: 'active',
	last_expense: 'e1',
	occurrences: 1,
	created_by: 'u1',
	ended_at: '',
	end_date: '',
	rev: 1,
	created: '',
	updated: ''
};

const build = (rows: ActivityRow[], withSeries = true) =>
	buildActivityEntries({
		activities: rows,
		participants,
		expenses: [{ id: 'e1', expense_date: '2026-02-05' }],
		series: withSeries ? [series] : []
	});

const text = (parts: { text: string }[]) => parts.map((part) => part.text).join('');

describe('activityTime', () => {
	it("reads PocketBase's timestamp", () => {
		expect(activityTime('2026-12-11 15:23:00.123Z').toISOString()).toBe('2026-12-11T15:23:00.123Z');
	});
});

describe('buildActivityEntries', () => {
	it('names the acting participant and links an expense only while it exists', () => {
		const [alive, gone] = build([
			activity({ expense: 'e1', data: 'Dinner' }),
			activity({ id: 'a2', activity_type: 'DELETE_EXPENSE', expense: 'e9', data: 'Lunch' })
		]);
		expect(alive).toMatchObject({ actor: 'Mia', title: 'Dinner', expenseId: 'e1' });
		expect(gone).toMatchObject({ actor: 'Mia', title: 'Lunch', expenseId: null });
	});

	it('keeps the expense number on entries about one expense, also once it is deleted', () => {
		const entries = build([
			activity({ expense: 'e1', expense_number: 4 }),
			activity({ id: 'a2', activity_type: 'DELETE_EXPENSE', expense: 'e9', expense_number: 9 }),
			activity({ id: 'a3', activity_type: 'RECURRING_PAUSED', expense: 'e1', expense_number: 4 }),
			activity({ id: 'a4', expense: 'e1' })
		]);
		expect(entries.map((entry) => entry.expenseNumber)).toEqual([4, 9, null, null]);
	});

	it('has no actor for a participant that is gone, and marks automatic occurrences', () => {
		const [orphan, automatic] = build([
			activity({ participant: 'p9' }),
			activity({
				id: 'a2',
				activity_type: 'RECURRING_OCCURRENCE',
				user: '',
				participant: '',
				expense: 'e1',
				series: 's1',
				data: 'Rent'
			})
		]);
		expect(orphan.actor).toBeNull();
		expect(orphan.automatic).toBe(false);
		expect(automatic).toMatchObject({ actor: null, automatic: true, seriesId: 's1' });
	});

	it('gives a started series its cadence and links the series while it exists', () => {
		const [started] = build([
			activity({ activity_type: 'RECURRING_CREATED', series: 's1', expense: 'e1', data: 'Rent' })
		]);
		expect(started.cadence).toBe('Every month on the 5th');
		expect(started.seriesId).toBe('s1');
		const [without] = build(
			[activity({ activity_type: 'RECURRING_CREATED', series: 's1', data: 'Rent' })],
			false
		);
		expect(without).toMatchObject({ cadence: null, seriesId: null });
	});

	it('reads the other person of a member event from the data, not the title', () => {
		const [removed] = build([activity({ activity_type: 'MEMBER_REMOVED', data: 'Gus' })]);
		expect(removed).toMatchObject({ person: 'Gus', title: '' });
	});
});

describe('activitySentence', () => {
	it('has a sentence for every type', () => {
		const sentences = ACTIVITY_TYPES.map((type) => {
			const [entry] = build([
				activity({ activity_type: type, data: 'Gus', expense: 'e1', series: 's1' })
			]);
			return text(activitySentence(entry, EN_US));
		});
		for (const sentence of sentences) {
			expect(sentence).not.toMatch(/[{}]/);
			expect(sentence.trim()).not.toBe('');
		}
	});

	it('words linking differently when people do it to their own participant', () => {
		const sentence = (type: 'PARTICIPANT_LINKED' | 'PARTICIPANT_UNLINKED', data: string) =>
			text(activitySentence(build([activity({ activity_type: type, data })])[0], EN_US));
		expect(sentence('PARTICIPANT_LINKED', 'Gus')).toBe('Mia linked Gus to an account');
		expect(sentence('PARTICIPANT_LINKED', 'Mia')).toBe(
			'Mia linked their account to their name in the group'
		);
		expect(sentence('PARTICIPANT_UNLINKED', 'Gus')).toBe('Mia unlinked Gus from an account');
		expect(sentence('PARTICIPANT_UNLINKED', 'Mia')).toBe(
			'Mia unlinked their account from their name in the group'
		);
	});

	it('splits the names out so they can be styled or linked', () => {
		const [entry] = build([activity({ expense: 'e1', data: 'Dinner' })]);
		expect(activitySentence(entry, EN_US)).toEqual([
			{ kind: 'actor', text: 'Mia' },
			{ kind: 'text', text: ' created the expense ' },
			{ kind: 'title', text: 'Dinner' }
		]);
	});

	it('never takes a title for markup', () => {
		const [entry] = build([activity({ data: '{actor} <b>x</b> {title}' })]);
		const parts = activitySentence(entry, EN_US);
		expect(parts.at(-1)).toEqual({ kind: 'title', text: '{actor} <b>x</b> {title}' });
	});

	it('says someone when the participant is gone, and the system for automatic entries', () => {
		const [orphan, automatic] = build([
			activity({ participant: 'p9', data: 'Dinner' }),
			activity({
				id: 'a2',
				activity_type: 'RECURRING_OCCURRENCE',
				user: '',
				participant: '',
				data: 'Rent'
			})
		]);
		expect(text(activitySentence(orphan, EN_US))).toBe('Someone created the expense Dinner');
		expect(text(activitySentence(automatic, EN_US))).toBe('Rent was added automatically');
	});

	it('tells a series that reached its end from one somebody stopped (bananasplit#164)', () => {
		const [reached, stopped] = build([
			activity({ activity_type: 'RECURRING_ENDED', user: '', participant: '', data: 'Gym' }),
			activity({ id: 'a2', activity_type: 'RECURRING_ENDED', data: 'Gym' })
		]);
		expect(reached.automatic).toBe(true);
		expect(text(activitySentence(reached, EN_US))).toBe(
			'The recurring expense Gym reached its end'
		);
		expect(stopped.automatic).toBe(false);
		expect(text(activitySentence(stopped, EN_US))).toMatch(/ ended the recurring expense Gym$/);
	});

	it('names the other person in member events', () => {
		const [removed, handed] = build([
			activity({ activity_type: 'MEMBER_REMOVED', data: 'Gus' }),
			activity({ id: 'a2', activity_type: 'OWNERSHIP_TRANSFERRED', data: 'Gus' })
		]);
		expect(text(activitySentence(removed, EN_US))).toBe('Mia removed Gus from the group');
		expect(text(activitySentence(handed, EN_US))).toBe('Mia made Gus the owner of the group');
	});

	it('tells what an import brought in, and makes do with a log entry it cannot read', () => {
		const [spliit, other, broken] = build([
			activity({
				activity_type: 'EXPENSES_BATCH_CREATED',
				data: JSON.stringify({ source: 'spliit', created: 13, exists: 0, skipped: 0 })
			}),
			activity({
				id: 'a2',
				activity_type: 'EXPENSES_BATCH_CREATED',
				data: JSON.stringify({ source: 'bank', created: 1 })
			}),
			activity({ id: 'a3', activity_type: 'EXPENSES_BATCH_CREATED', data: 'not json' })
		]);
		expect(text(activitySentence(spliit, EN_US))).toBe('Mia imported 13 expenses from Spliit');
		expect(text(activitySentence(other, EN_US))).toBe('Mia imported 1 expense from bank');
		expect(text(activitySentence(broken, EN_US))).toBe('Mia made a change');
	});

	it('says when a deletion is planned, if the date is known', () => {
		const [dated, undated] = build([
			activity({ activity_type: 'SCHEDULE_GROUP_DELETION', data: '2027-01-10 00:00:00.000Z' }),
			activity({ id: 'a2', activity_type: 'SCHEDULE_GROUP_DELETION', data: '' })
		]);
		expect(text(activitySentence(dated, EN_US))).toMatch(
			/^Mia scheduled the group for deletion on /
		);
		expect(text(activitySentence(undated, EN_US))).toBe('Mia scheduled the group for deletion');
		expect(text(activitySentence(dated, { ...EN_US, dateLong: 'iso' }))).toMatch(
			/^Mia scheduled the group for deletion on 2027-01-(09|10)$/
		);
	});
});

describe('who did it', () => {
	const entry = (fields: Partial<ActivityRow>) =>
		buildActivityEntries({
			activities: [activity(fields)],
			participants,
			expenses: [],
			series: []
		})[0];

	it('prefers the live participant name, so a rename shows', () => {
		expect(entry({ participant: 'p1', actor_name: 'Old name' }).actor).toBe('Mia');
	});

	it('falls back to the name kept on the row once the participant is deleted', () => {
		expect(entry({ participant: '', actor_name: 'Dee' }).actor).toBe('Dee');
		expect(entry({ participant: 'gone', actor_name: 'Dee' }).actor).toBe('Dee');
	});

	it('has nobody only when neither is there', () => {
		expect(entry({ participant: '', actor_name: '' }).actor).toBeNull();
		expect(entry({ participant: 'gone', actor_name: '' }).actor).toBeNull();
	});
});
