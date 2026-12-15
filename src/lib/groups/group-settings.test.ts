import { describe, expect, it } from 'vitest';
import {
	participantNote,
	participantsWithExpenses,
	selectableParticipants
} from './group-settings.js';

const expense = (paidBy: string, ...owed: string[]) => ({
	paid_by: paidBy,
	paid_for: owed.map((participant) => ({ participant, shares: 100, amount: 1 }))
});

describe('participantsWithExpenses', () => {
	it('collects payers and the people expenses were paid for', () => {
		expect(participantsWithExpenses([expense('a', 'b', 'c'), expense('d', 'a')])).toEqual(
			new Set(['a', 'b', 'c', 'd'])
		);
	});

	it('is empty without expenses', () => {
		expect(participantsWithExpenses([])).toEqual(new Set());
	});
});

describe('participantNote', () => {
	const used = new Set(['used']);

	it('marks the signed-in user and other members as linked and not removable', () => {
		expect(participantNote({ id: 'p1', user: 'me' }, 'me', used)).toMatchObject({
			label: 'You',
			keepReason: expect.stringContaining('account')
		});
		expect(participantNote({ id: 'p2', user: 'other' }, 'me', used)).toMatchObject({
			label: 'Member',
			keepReason: expect.stringContaining('account')
		});
	});

	it('keeps guests with expenses and lets unused guests go', () => {
		expect(participantNote({ id: 'used', user: '' }, 'me', used)).toMatchObject({
			label: 'Guest',
			keepReason: expect.stringContaining('expenses')
		});
		expect(participantNote({ id: 'free', user: '' }, 'me', used)).toEqual({
			label: 'Guest',
			keepReason: undefined
		});
	});

	it('adds nothing for a row that is not stored yet', () => {
		expect(participantNote(undefined, 'me', used)).toBeUndefined();
	});
});

describe('selectableParticipants', () => {
	const people = [
		{ id: 'a', inactive: false },
		{ id: 'b', inactive: true },
		{ id: 'c', inactive: true },
		{ id: 'd' }
	];

	it('leaves deactivated participants out of a new expense, and reads a missing flag as active', () => {
		expect(selectableParticipants(people).map((p) => p.id)).toEqual(['a', 'd']);
	});

	it('keeps the deactivated ones an edited expense already names, as payer or payee', () => {
		const expense = { paid_by: 'b', paid_for: [{ participant: 'c', shares: 100, amount: 1 }] };
		expect(selectableParticipants(people, expense).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
	});
});
