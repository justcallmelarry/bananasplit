import { errorStatus, isNetworkError, pbFieldCodes } from '../pb-errors.js';
import { RemoteConflictError } from '../repo/remote.js';
import type { OpConflict, OpFailure, OpType } from './types.js';

/** What a failed attempt means for the change that was being sent. */
export type AttemptOutcome =
	/** Nothing is wrong with the change: try again later. */
	| { kind: 'retry'; message: string; unreachable: boolean }
	/** The session was refused: pause everything until the user signs in again. */
	| { kind: 'auth' }
	/** The server's state already is what the change wanted; the change is finished. */
	| { kind: 'done' }
	| { kind: 'failed'; failure: OpFailure; message: string }
	| { kind: 'conflict'; conflict: OpConflict; message: string };

const t = {
	network: "Couldn't reach the server.",
	server: 'The server had a problem. It will be tried again.',
	rateLimited: 'Too many requests. It will be tried again shortly.',
	access: "You can't change this group any more: you were removed from it, or it was deleted.",
	missing: 'This expense no longer exists.',
	invalid: 'The server did not accept it',
	taken: 'An expense with this id already exists with different content.',
	stale: 'Someone else changed this expense first.',
	deleted: 'Someone deleted this expense.'
};

/**
 * Sorts a failed send into what the queue should do next. Only a missing answer, a 5xx or a rate
 * limit are retried by themselves; everything else needs a person, but never loses the change.
 */
export function classifyAttemptError(err: unknown, type: OpType): AttemptOutcome {
	if (isNetworkError(err)) return { kind: 'retry', message: t.network, unreachable: true };

	if (err instanceof RemoteConflictError) {
		if (err.kind === 'deleted') {
			return type === 'update'
				? { kind: 'conflict', conflict: { kind: 'deleted' }, message: t.deleted }
				: { kind: 'done' };
		}
		if (err.kind === 'stale') {
			if (err.current) {
				return {
					kind: 'conflict',
					conflict: { kind: 'stale', theirs: err.current },
					message: t.stale
				};
			}
			return { kind: 'retry', message: t.stale, unreachable: false };
		}
		return { kind: 'failed', failure: 'invalid', message: t.taken };
	}

	const status = errorStatus(err);
	if (status === 401) return { kind: 'auth' };
	if (status === 403) return { kind: 'failed', failure: 'access', message: t.access };
	if (status === 404) {
		if (type === 'delete') return { kind: 'done' };
		if (type === 'update') {
			return { kind: 'conflict', conflict: { kind: 'deleted' }, message: t.deleted };
		}
		return { kind: 'failed', failure: 'access', message: t.access };
	}
	if (status === 400) {
		const detail = Object.entries(pbFieldCodes(err))
			.map(([field, code]) => `${field}: ${code}`)
			.join(', ');
		return {
			kind: 'failed',
			failure: 'invalid',
			message: detail ? `${t.invalid} (${detail}).` : `${t.invalid}.`
		};
	}
	return {
		kind: 'retry',
		message: status === 429 ? t.rateLimited : t.server,
		unreachable: false
	};
}
