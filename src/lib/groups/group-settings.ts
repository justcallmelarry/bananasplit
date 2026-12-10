import type { ExpenseRow, ParticipantRow } from '../db/types.js';

export type ParticipantNote = { label: string; keepReason?: string };

/** The participants an expense names as payer or among who it was paid for. */
export function participantsWithExpenses(
	expenses: readonly Pick<ExpenseRow, 'paid_by' | 'paid_for'>[]
): Set<string> {
	const ids = new Set<string>();
	for (const expense of expenses) {
		ids.add(expense.paid_by);
		for (const row of expense.paid_for) ids.add(row.participant);
	}
	return ids;
}

/**
 * The chip and the reason a participant of an existing group stays, as the settings form shows
 * them. Mirrors what the server refuses: a participant with expenses or linked to an account
 * cannot be removed. A row without a stored participant is new and carries no note.
 */
export function participantNote(
	participant: Pick<ParticipantRow, 'id' | 'user'> | undefined,
	userId: string,
	withExpenses: ReadonlySet<string>
): ParticipantNote | undefined {
	if (!participant) return undefined;
	if (participant.user) {
		return {
			label: participant.user === userId ? 'You' : 'Member',
			keepReason: 'Linked to an account, so it cannot be removed.'
		};
	}
	return {
		label: 'Guest',
		keepReason: withExpenses.has(participant.id)
			? 'Has expenses, so it cannot be removed.'
			: undefined
	};
}
