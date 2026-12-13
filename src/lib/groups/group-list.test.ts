import { describe, expect, it } from 'vitest';
import { group, participant } from '../repo/test-support.js';
import {
	buildArchivedGroups,
	buildGroupCards,
	buildScheduledGroups,
	inviteUrl,
	type GroupListInput
} from './group-list.js';

const created = (id: string, createdAt: string, extra: Partial<ReturnType<typeof group>> = {}) => ({
	...group(id),
	name: id,
	created: `${createdAt} 10:00:00.000Z`,
	...extra
});

function input(overrides: Partial<GroupListInput> = {}): GroupListInput {
	return {
		userId: 'u1',
		groups: [],
		participants: [],
		favoriteIds: new Set(),
		summaries: [],
		localBalances: new Map(),
		localLastExpense: new Map(),
		...overrides
	};
}

const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

describe('buildGroupCards', () => {
	it('shows name, participant count, last expense date and ownership', () => {
		const cards = buildGroupCards(
			input({
				groups: [created('g1', '2026-01-01'), created('g2', '2026-01-02', { owner: 'u2' })],
				participants: [participant('a', 'g1'), participant('b', 'g1'), participant('c', 'g2')],
				summaries: [{ group: 'g1', last_expense_date: '2026-05-05' }]
			})
		);
		expect(cards.find((c) => c.id === 'g1')).toMatchObject({
			name: 'g1',
			participantCount: 2,
			lastExpenseDate: '2026-05-05',
			isOwner: true
		});
		expect(cards.find((c) => c.id === 'g2')).toMatchObject({
			participantCount: 1,
			lastExpenseDate: '',
			isOwner: false
		});
	});

	it('orders by latest expense, falling back to the day the group was created', () => {
		const cards = buildGroupCards(
			input({
				groups: [
					created('old', '2026-01-01'),
					created('fresh-no-expenses', '2026-06-01'),
					created('active', '2026-02-01')
				],
				summaries: [{ group: 'active', last_expense_date: '2026-04-01' }]
			})
		);
		expect(ids(cards)).toEqual(['fresh-no-expenses', 'active', 'old']);
	});

	it('pins favourites first, each side ordered by activity', () => {
		const cards = buildGroupCards(
			input({
				groups: [
					created('a', '2026-01-01'),
					created('b', '2026-03-01'),
					created('c', '2026-02-01'),
					created('d', '2026-04-01')
				],
				favoriteIds: new Set(['a', 'c'])
			})
		);
		expect(ids(cards)).toEqual(['c', 'a', 'd', 'b']);
		expect(cards.map((c) => c.favorite)).toEqual([true, true, false, false]);
	});

	it('takes the newer of the server date and what the mirror holds', () => {
		const groups = [created('g1', '2026-01-01')];
		const summaries = [{ group: 'g1', last_expense_date: '2026-03-01' }];

		const offlineAdded = buildGroupCards(
			input({ groups, summaries, localLastExpense: new Map([['g1', '2026-03-09']]) })
		);
		expect(offlineAdded[0].lastExpenseDate).toBe('2026-03-09');

		const staleMirror = buildGroupCards(
			input({ groups, summaries, localLastExpense: new Map([['g1', '2026-02-01']]) })
		);
		expect(staleMirror[0].lastExpenseDate).toBe('2026-03-01');
	});

	it('leaves out groups scheduled for deletion', () => {
		const cards = buildGroupCards(
			input({
				groups: [
					created('kept', '2026-01-01'),
					created('going', '2026-01-02', { delete_at: '2026-12-31' })
				]
			})
		);
		expect(ids(cards)).toEqual(['kept']);
	});

	it('leaves out archived groups, favourites too', () => {
		const cards = buildGroupCards(
			input({
				groups: [
					created('kept', '2026-01-01'),
					created('over', '2026-01-02', { archived_at: '2026-06-01 00:00:00.000Z' })
				],
				favoriteIds: new Set(['over'])
			})
		);
		expect(ids(cards)).toEqual(['kept']);
	});

	it('breaks ties by name and then id, so the order never jumps around', () => {
		const cards = buildGroupCards(
			input({
				groups: [created('b', '2026-01-01'), created('a', '2026-01-01'), created('c', '2026-01-01')]
			})
		);
		expect(ids(cards)).toEqual(['a', 'b', 'c']);
	});

	it('is empty without groups', () => {
		expect(buildGroupCards(input())).toEqual([]);
	});
});

describe('buildGroupCards balances', () => {
	const mine = (groupId: string) => participant(`me-${groupId}`, groupId, 'u1');
	const summary = (groupId: string, balance?: number) => ({
		group: groupId,
		last_expense_date: '',
		balance
	});

	it('carries what the user owes or is owed, in the currency of the group', () => {
		const cards = buildGroupCards(
			input({
				groups: [
					created('trip', '2026-01-01', { currency: 'kr', currency_code: 'SEK' }),
					created('flat', '2026-01-02')
				],
				participants: [mine('trip'), mine('flat')],
				summaries: [summary('trip', -784688), summary('flat', 1500)]
			})
		);
		const trip = cards.find((c) => c.id === 'trip')!.balance!;
		expect([trip.amount, trip.currency.code]).toEqual([-784688, 'SEK']);
		const flat = cards.find((c) => c.id === 'flat')!.balance!;
		expect([flat.amount, flat.currency.code]).toEqual([1500, 'USD']);
	});

	it("prefers the device's own figure to the server's", () => {
		const [card] = buildGroupCards(
			input({
				groups: [created('g1', '2026-01-01')],
				participants: [mine('g1')],
				summaries: [summary('g1', 100)],
				localBalances: new Map([['g1', 250]])
			})
		);
		expect(card.balance?.amount).toBe(250);
	});

	it('keeps a settled group at zero, so the row can say so', () => {
		const [card] = buildGroupCards(
			input({
				groups: [created('g1', '2026-01-01')],
				participants: [mine('g1')],
				summaries: [summary('g1', 0)]
			})
		);
		expect(card.balance?.amount).toBe(0);
	});

	it('has none without a participant of the user or without a known figure', () => {
		const cards = buildGroupCards(
			input({
				groups: [created('guest', '2026-01-01'), created('unknown', '2026-01-02')],
				participants: [participant('x', 'guest', 'u2'), mine('unknown')],
				summaries: [summary('guest', 500), summary('unknown', undefined)]
			})
		);
		expect(cards.map((c) => c.balance)).toEqual([null, null]);
	});
});

describe('inviteUrl', () => {
	it('points at the invite page', () => {
		expect(inviteUrl('https://split.example', 'abc')).toBe('https://split.example/invite/abc');
	});
});

describe('buildScheduledGroups', () => {
	it('lists only the scheduled groups, soonest first, and says which the user owns', () => {
		const groups = [
			created('kept', '2026-01-01'),
			created('later', '2026-01-02', { delete_at: '2026-12-31 00:00:00.000Z', owner: 'u2' }),
			created('sooner', '2026-01-03', { delete_at: '2026-06-01 00:00:00.000Z' })
		];
		expect(buildScheduledGroups(groups, 'u1')).toEqual([
			{ id: 'sooner', name: 'sooner', deleteAt: '2026-06-01 00:00:00.000Z', isOwner: true },
			{ id: 'later', name: 'later', deleteAt: '2026-12-31 00:00:00.000Z', isOwner: false }
		]);
	});

	it('is empty when nothing is scheduled', () => {
		expect(buildScheduledGroups([created('a', '2026-01-01')], 'u1')).toEqual([]);
	});
});

describe('buildArchivedGroups', () => {
	it('lists only archived groups, the latest archived first, and says which the user owns', () => {
		const groups = [
			created('active', '2026-01-01'),
			created('old', '2026-01-02', { archived_at: '2026-03-01 00:00:00.000Z', owner: 'u2' }),
			created('new', '2026-01-03', { archived_at: '2026-06-01 00:00:00.000Z' })
		];
		expect(buildArchivedGroups(groups, 'u1')).toEqual([
			{ id: 'new', name: 'new', archivedAt: '2026-06-01 00:00:00.000Z', isOwner: true },
			{ id: 'old', name: 'old', archivedAt: '2026-03-01 00:00:00.000Z', isOwner: false }
		]);
	});

	it('leaves out a group that is also scheduled for deletion, which is listed as that', () => {
		const groups = [
			created('both', '2026-01-01', {
				archived_at: '2026-03-01 00:00:00.000Z',
				delete_at: '2026-12-31 00:00:00.000Z'
			})
		];
		expect(buildArchivedGroups(groups, 'u1')).toEqual([]);
		expect(buildScheduledGroups(groups, 'u1').map((g) => g.id)).toEqual(['both']);
	});

	it('is empty when nothing is archived', () => {
		expect(buildArchivedGroups([created('a', '2026-01-01')], 'u1')).toEqual([]);
	});
});
