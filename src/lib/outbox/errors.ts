import { m } from '#lib/i18n/index.svelte.js';
import { errorStatus, isNetworkError, pbFieldCodes } from '../pb-errors.js';
import { RemoteConflictError, RemoteUploadError } from '../repo/remote.js';
import type { OpConflict, OpFailure, OpType, OutboxOp } from './types.js';

/** What a failed attempt means for the change that was being sent. */
export type AttemptOutcome =
	/** Nothing is wrong with the change: try again later. */
	| { kind: 'retry'; message: string; unreachable: boolean }
	/** The session was refused: pause everything until the user signs in again. */
	| { kind: 'auth' }
	/** The server's state already is what the change wanted; the change is finished. */
	| { kind: 'done' }
	| { kind: 'failed'; failure: OpFailure; message: string; gone?: string[] }
	| { kind: 'conflict'; conflict: OpConflict; message: string };

/**
 * Sorts a failed send into what the queue should do next. Only a missing answer, a 5xx or a rate
 * limit are retried by themselves; everything else needs a person, but never loses the change.
 */
export function classifyAttemptError(
	err: unknown,
	type: OpType,
	op?: Pick<OutboxOp, 'payload' | 'participantNames'>
): AttemptOutcome {
	if (isNetworkError(err))
		return { kind: 'retry', message: m('Errors.network'), unreachable: true };

	if (err instanceof RemoteConflictError) {
		if (err.kind === 'deleted') {
			if (type !== 'update') return { kind: 'done' };
			const conflict: OpConflict = err.current
				? { kind: 'deleted', theirs: err.current, theirsDocuments: err.currentDocuments }
				: { kind: 'deleted' };
			return { kind: 'conflict', conflict, message: m('Errors.deleted') };
		}
		if (err.kind === 'stale') {
			if (err.current) {
				return {
					kind: 'conflict',
					conflict: {
						kind: 'stale',
						theirs: err.current,
						theirsDocuments: err.currentDocuments
					},
					message: m('Errors.stale')
				};
			}
			return { kind: 'retry', message: m('Errors.stale'), unreachable: false };
		}
		return { kind: 'failed', failure: 'invalid', message: m('Errors.taken') };
	}

	if (err instanceof RemoteUploadError) {
		return { kind: 'failed', failure: 'invalid', message: m(`Errors.upload.${err.problem}`) };
	}

	const status = errorStatus(err);
	if (status === 401) return { kind: 'auth' };
	if (type === 'restore' && (status === 404 || status === 409)) {
		return { kind: 'failed', failure: 'access', message: m('Errors.restoreExpired') };
	}
	if (status === 403) return { kind: 'failed', failure: 'access', message: m('Errors.access') };
	if (status === 404) {
		if (type === 'delete') return { kind: 'done' };
		if (type === 'update') {
			return { kind: 'conflict', conflict: { kind: 'deleted' }, message: m('Errors.deleted') };
		}
		return { kind: 'failed', failure: 'access', message: m('Errors.access') };
	}
	if (status === 423) {
		return { kind: 'retry', message: m('Errors.scheduledForDeletion'), unreachable: false };
	}
	if (status === 400) {
		const gone = op ? goneParticipants(pbFieldCodes(err), op.payload) : [];
		if (gone.length) {
			const names = gone.map((id) => op?.participantNames?.[id] || m('Errors.someone'));
			return {
				kind: 'failed',
				failure: 'invalid',
				message: m('Errors.participantsGone', { count: gone.length, names: names.join(', ') }),
				gone
			};
		}
		const detail = Object.entries(pbFieldCodes(err))
			.map(([field, code]) => `${field}: ${code}`)
			.join(', ');
		return {
			kind: 'failed',
			failure: 'invalid',
			message: detail ? `${m('Errors.invalid')} (${detail}).` : `${m('Errors.invalid')}.`
		};
	}
	return {
		kind: 'retry',
		message: status === 429 ? m('Errors.rateLimited') : m('Errors.server'),
		unreachable: false
	};
}

/**
 * The participants a payload names that the server says are not in the group: its field errors on
 * `paidBy` and `paidFor.N.participant`, mapped back to the ids that were sent.
 */
function goneParticipants(codes: Record<string, string>, payload: OutboxOp['payload']): string[] {
	if (!payload) return [];
	const ids = new Set<string>();
	for (const [field, code] of Object.entries(codes)) {
		if (code !== 'invalid') continue;
		if (field === 'paidBy') ids.add(payload.paidBy);
		const row = /^paidFor\.(\d+)\.participant$/.exec(field);
		const participant = row ? payload.paidFor[Number(row[1])]?.participant : undefined;
		if (participant) ids.add(participant);
	}
	return [...ids];
}
