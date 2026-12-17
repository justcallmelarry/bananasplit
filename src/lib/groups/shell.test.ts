import { describe, expect, it } from 'vitest';
import {
	activeTab,
	deletedExpensesPath,
	expenseEditPath,
	expensePath,
	findActiveParticipant,
	GROUP_TABS,
	isGroupRoot,
	occurrencesPath,
	recurringPath,
	seriesPath,
	shellState,
	tabPath
} from './shell.js';

describe('isGroupRoot', () => {
	it('is true for the group pages themselves and false for pages inside them', () => {
		expect(isGroupRoot('/groups/g1/expenses', 'g1')).toBe(true);
		expect(isGroupRoot('/groups/g1/expenses/', 'g1')).toBe(true);
		expect(isGroupRoot('/groups/g1/recurring', 'g1')).toBe(true);
		expect(isGroupRoot('/groups/g1/expenses/create', 'g1')).toBe(false);
		expect(isGroupRoot('/groups/g1/expenses/abc/edit', 'g1')).toBe(false);
		expect(isGroupRoot('/groups/g2/expenses', 'g1')).toBe(false);
	});
});

describe('activeTab', () => {
	it('matches each tab and its deeper pages', () => {
		for (const { key } of GROUP_TABS) {
			expect(activeTab(`/groups/g1/${key}`, 'g1')).toBe(key);
			expect(activeTab(`/groups/g1/${key}/`, 'g1')).toBe(key);
		}
		expect(activeTab('/groups/g1/expenses/new', 'g1')).toBe('expenses');
		expect(activeTab('/groups/g1/recurring', 'g1')).toBe('information');
		expect(activeTab('/groups/g1/expenses/abc/edit', 'g1')).toBe('expenses');
	});

	it('is null outside the group or on an unknown segment', () => {
		expect(activeTab('/groups/g1', 'g1')).toBeNull();
		expect(activeTab('/groups/g2/expenses', 'g1')).toBeNull();
		expect(activeTab('/groups/g1/expensesx', 'g1')).toBeNull();
		expect(activeTab('/groups/g1/nope', 'g1')).toBeNull();
	});

	it('round-trips with tabPath', () => {
		for (const { key } of GROUP_TABS) expect(activeTab(tabPath('g1', key), 'g1')).toBe(key);
	});

	it('keeps Spliit tab order', () => {
		expect(GROUP_TABS.map((t) => t.key)).toEqual([
			'expenses',
			'balances',
			'stats',
			'activity',
			'information',
			'settings'
		]);
	});
});

describe('shellState', () => {
	const base = {
		hasGroup: false,
		groupSynced: true,
		mirrorReady: true,
		syncStatus: 'idle',
		lastSyncedAt: null
	} as const;

	it('renders a group that is in the mirror even offline or mid-sync', () => {
		for (const syncStatus of ['idle', 'syncing', 'offline', 'error'] as const) {
			expect(shellState({ ...base, hasGroup: true, syncStatus })).toBe('ready');
		}
	});

	it('holds a group whose data was never pulled until the first sync, unless that cannot happen', () => {
		const overviewOnly = { ...base, hasGroup: true, groupSynced: false };
		expect(shellState(overviewOnly)).toBe('loading');
		expect(shellState({ ...overviewOnly, syncStatus: 'syncing' })).toBe('loading');
		expect(shellState({ ...overviewOnly, lastSyncedAt: 1 })).toBe('loading');
		expect(shellState({ ...overviewOnly, syncStatus: 'offline' })).toBe('ready');
		expect(shellState({ ...overviewOnly, syncStatus: 'error' })).toBe('ready');
	});

	it('waits for the mirror and for the first sync', () => {
		expect(shellState({ ...base, mirrorReady: false })).toBe('loading');
		expect(shellState({ ...base, syncStatus: 'syncing' })).toBe('loading');
		expect(shellState(base)).toBe('loading');
	});

	it('calls a group missing only after a successful sync', () => {
		expect(shellState({ ...base, lastSyncedAt: 1 })).toBe('missing');
	});

	it('never redirects because the network is down', () => {
		expect(shellState({ ...base, syncStatus: 'offline' })).toBe('unavailable');
		expect(shellState({ ...base, syncStatus: 'offline', lastSyncedAt: 1 })).toBe('unavailable');
		expect(shellState({ ...base, syncStatus: 'error' })).toBe('unavailable');
	});
});

describe('findActiveParticipant', () => {
	const people = [
		{ id: 'a', user: '' },
		{ id: 'b', user: 'u1' }
	];

	it('finds the participant linked to the user', () => {
		expect(findActiveParticipant(people, 'u1')?.id).toBe('b');
	});

	it('is undefined without a link or a user', () => {
		expect(findActiveParticipant(people, 'u2')).toBeUndefined();
		expect(findActiveParticipant(people, null)).toBeUndefined();
		expect(findActiveParticipant(people, '')).toBeUndefined();
	});
});

describe('expense view paths', () => {
	it('names the recurring list, one series on it and the occurrences of a series', () => {
		expect(recurringPath('g1')).toBe('/groups/g1/information');
		expect(seriesPath('g1', 's 1')).toBe('/groups/g1/information?series=s%201');
		expect(occurrencesPath('g1', 's 1')).toBe('/groups/g1/expenses?series=s%201');
		expect(deletedExpensesPath('g1')).toBe('/groups/g1/expenses?view=deleted');
	});

	it("names an expense's page and its form, which can return to the list", () => {
		expect(expensePath('g1', 'e1')).toBe('/groups/g1/expenses/e1');
		expect(expenseEditPath('g1', 'e1')).toBe('/groups/g1/expenses/e1/edit');
		expect(expenseEditPath('g1', 'e1', 'list')).toBe('/groups/g1/expenses/e1/edit?from=list');
		expect(isGroupRoot('/groups/g1/expenses/e1', 'g1')).toBe(false);
		expect(activeTab('/groups/g1/expenses/e1', 'g1')).toBe('expenses');
	});
});
