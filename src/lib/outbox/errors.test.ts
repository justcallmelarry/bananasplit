import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import type { DocumentRow, ExpenseRow } from '../db/types.js';
import type { ExpenseFormValues } from '../schemas.js';
import { RemoteConflictError, RemoteUploadError } from '../repo/remote.js';
import { classifyAttemptError } from './errors.js';
import { retryDelay, RETRY_BASE_MS, RETRY_MAX_MS } from './retry.js';

const http = (status: number, data: object = {}) =>
	new ClientResponseError({ status, response: { data } });

describe('classifyAttemptError', () => {
	it('fails a change whose picture the server refused, so it can be fixed in the form', () => {
		for (const problem of ['groupLimit', 'disabled', 'tooLarge', 'uploadFailed'] as const) {
			expect(classifyAttemptError(new RemoteUploadError(problem), 'create')).toMatchObject({
				kind: 'failed',
				failure: 'invalid',
				message: expect.stringMatching(/photo|documents/i)
			});
		}
	});

	it('retries when the server cannot be reached, whatever the change', () => {
		for (const type of ['create', 'update', 'delete'] as const) {
			expect(classifyAttemptError(http(0), type).kind).toBe('retry');
			expect(classifyAttemptError(new TypeError('Failed to fetch'), type).kind).toBe('retry');
		}
	});

	it('retries on server errors and rate limits', () => {
		expect(classifyAttemptError(http(500), 'create').kind).toBe('retry');
		expect(classifyAttemptError(http(503), 'update').kind).toBe('retry');
		expect(classifyAttemptError(http(429), 'update').kind).toBe('retry');
	});

	it('keeps retrying a change for a group scheduled for deletion, saying why', () => {
		expect(classifyAttemptError(http(423), 'update')).toMatchObject({
			kind: 'retry',
			message: expect.stringContaining('scheduled for deletion'),
			unreachable: false
		});
	});

	it('hands a 401 to the session flow', () => {
		expect(classifyAttemptError(http(401), 'create')).toEqual({ kind: 'auth' });
	});

	it('fails a 403 as an access problem that can only be discarded', () => {
		expect(classifyAttemptError(http(403), 'update')).toMatchObject({
			kind: 'failed',
			failure: 'access'
		});
	});

	it('fails a 400 as fixable and says which fields', () => {
		const outcome = classifyAttemptError(
			http(400, { paidFor: { code: 'invalid', message: 'x' } }),
			'create'
		);
		expect(outcome).toMatchObject({ kind: 'failed', failure: 'invalid' });
		expect((outcome as { message: string }).message).toContain('paidFor: invalid');
	});

	describe('a participant someone else removed', () => {
		const payload = {
			paidBy: 'pat',
			paidFor: [
				{ participant: 'ann', shares: 100 },
				{ participant: 'pat', shares: 100 },
				{ participant: 'sam', shares: 100 }
			]
		} as unknown as ExpenseFormValues;

		it('names who is gone, from the names kept when the change was queued', () => {
			const outcome = classifyAttemptError(
				http(400, {
					paidBy: { code: 'invalid', message: 'x' },
					'paidFor.1.participant': { code: 'invalid', message: 'x' }
				}),
				'update',
				{ payload, participantNames: { pat: 'Pat', ann: 'Ann' } }
			);
			expect(outcome).toMatchObject({ kind: 'failed', failure: 'invalid', gone: ['pat'] });
			expect((outcome as { message: string }).message).toBe(
				'Pat is no longer in this group. Open the expense to pick someone else.'
			);
		});

		it('lists several, and says "A participant" when no name was kept', () => {
			const outcome = classifyAttemptError(
				http(400, {
					'paidFor.0.participant': { code: 'invalid', message: 'x' },
					'paidFor.2.participant': { code: 'invalid', message: 'x' }
				}),
				'create',
				{ payload, participantNames: { sam: 'Sam' } }
			);
			expect(outcome).toMatchObject({ gone: ['ann', 'sam'] });
			expect((outcome as { message: string }).message).toContain(
				'A participant, Sam are no longer'
			);
		});

		it('leaves other 400s as a plain list of fields', () => {
			const outcome = classifyAttemptError(
				http(400, { category: { code: 'invalid', message: 'x' } }),
				'create',
				{ payload, participantNames: {} }
			);
			expect(outcome).toMatchObject({ kind: 'failed', failure: 'invalid' });
			expect(outcome).not.toHaveProperty('gone');
			expect((outcome as { message: string }).message).toContain('category: invalid');
		});
	});

	it('reads 404 by what was being done', () => {
		expect(classifyAttemptError(http(404), 'delete')).toEqual({ kind: 'done' });
		expect(classifyAttemptError(http(404), 'update')).toMatchObject({
			kind: 'conflict',
			conflict: { kind: 'deleted' }
		});
		expect(classifyAttemptError(http(404), 'create')).toMatchObject({
			kind: 'failed',
			failure: 'access'
		});
	});

	it("makes a stale 409 a conflict carrying the server's expense", () => {
		const theirs = { id: 'e1', rev: 5 } as ExpenseRow;
		expect(classifyAttemptError(new RemoteConflictError('stale', theirs), 'update')).toMatchObject({
			kind: 'conflict',
			conflict: { kind: 'stale', theirs }
		});
		expect(classifyAttemptError(new RemoteConflictError('stale', theirs), 'delete')).toMatchObject({
			kind: 'conflict'
		});
	});

	it("keeps the server's documents in a stale conflict", () => {
		const theirs = { id: 'e1', rev: 5 } as ExpenseRow;
		const documents = [{ id: 'd1', expense: 'e1' }] as DocumentRow[];
		expect(
			classifyAttemptError(new RemoteConflictError('stale', theirs, documents), 'update')
		).toMatchObject({ conflict: { kind: 'stale', theirs, theirsDocuments: documents } });
	});

	it('treats a deleted expense as finished work for a create or a delete', () => {
		expect(classifyAttemptError(new RemoteConflictError('deleted', null), 'create')).toEqual({
			kind: 'done'
		});
		expect(classifyAttemptError(new RemoteConflictError('deleted', null), 'delete')).toEqual({
			kind: 'done'
		});
		expect(classifyAttemptError(new RemoteConflictError('deleted', null), 'update')).toMatchObject({
			kind: 'conflict',
			conflict: { kind: 'deleted' }
		});
	});

	it('fails a taken id', () => {
		expect(classifyAttemptError(new RemoteConflictError('taken', null), 'create')).toMatchObject({
			kind: 'failed',
			failure: 'invalid'
		});
	});
});

describe('retryDelay', () => {
	it('doubles up to the cap, with jitter between half and all of each step', () => {
		expect(retryDelay(1, 0)).toBe(RETRY_BASE_MS / 2);
		expect(retryDelay(1, 0.999)).toBeLessThanOrEqual(RETRY_BASE_MS);
		expect(retryDelay(3, 0)).toBe((RETRY_BASE_MS * 4) / 2);
		expect(retryDelay(50, 0)).toBe(RETRY_MAX_MS / 2);
		expect(retryDelay(50, 0.9999)).toBeLessThanOrEqual(RETRY_MAX_MS);
	});

	it('never goes backwards as failures pile up', () => {
		let last = 0;
		for (let n = 1; n < 15; n++) {
			const delay = retryDelay(n, 0);
			expect(delay).toBeGreaterThanOrEqual(last);
			last = delay;
		}
	});
});
