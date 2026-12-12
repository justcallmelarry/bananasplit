import { m } from '#lib/i18n/index.svelte.js';
import { errorStatus, isNetworkError, pbFieldCodes } from '../pb-errors.js';
import { RemoteConflictError, RemoteUploadError } from '../repo/remote.js';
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

/**
 * Sorts a failed send into what the queue should do next. Only a missing answer, a 5xx or a rate
 * limit are retried by themselves; everything else needs a person, but never loses the change.
 */
export function classifyAttemptError(err: unknown, type: OpType): AttemptOutcome {
	if (isNetworkError(err))
		return { kind: 'retry', message: m('Errors.network'), unreachable: true };

	if (err instanceof RemoteConflictError) {
		if (err.kind === 'deleted') {
			return type === 'update'
				? { kind: 'conflict', conflict: { kind: 'deleted' }, message: m('Errors.deleted') }
				: { kind: 'done' };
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
