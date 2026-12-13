import { ClientResponseError } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { inviteEmailErrorMessage } from './invite-email.js';

const failure = (status: number, data: unknown = {}) =>
	new ClientResponseError({ status, response: { status, message: 'x', data } });

describe('inviteEmailErrorMessage', () => {
	it('tells the daily limit from the per-IP one, both 429', () => {
		const daily = inviteEmailErrorMessage(
			failure(429, { limit: { code: 'dailyLimit', message: 'x' } })
		);
		const burst = inviteEmailErrorMessage(failure(429));
		expect(daily).not.toBe(burst);
	});

	it('has a sentence for each way it can fail, all different', () => {
		const sentences = [
			inviteEmailErrorMessage(failure(0)),
			inviteEmailErrorMessage(failure(502, { mail: { code: 'sendFailed', message: 'x' } })),
			inviteEmailErrorMessage(failure(403)),
			inviteEmailErrorMessage(failure(404)),
			inviteEmailErrorMessage(failure(423)),
			inviteEmailErrorMessage(failure(500))
		];
		expect(new Set(sentences).size).toBe(sentences.length);
		for (const sentence of sentences) expect(sentence).not.toBe('');
	});
});
