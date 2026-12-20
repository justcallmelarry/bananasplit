import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldErrors } from '../form-errors.js';
import { joinGroupSchema } from '../schemas.js';
import { validateJoinGroup } from './invite-input.js';

function zodErrors(body: unknown) {
	const result = joinGroupSchema.safeParse(body);
	return result.success ? null : fieldErrors(result.error);
}

describe('validateJoinGroup', () => {
	it('accepts a claim, a trimmed new name or no participant', () => {
		expect(validateJoinGroup({ participantId: 'abc123' }).value).toEqual({
			participantId: 'abc123',
			newParticipantName: null,
			noParticipant: false
		});
		expect(validateJoinGroup({ newParticipantName: ' Dana ' }).value).toEqual({
			participantId: null,
			newParticipantName: 'Dana',
			noParticipant: false
		});
		expect(validateJoinGroup({ noParticipant: true }).value).toEqual({
			participantId: null,
			newParticipantName: null,
			noParticipant: true
		});
	});

	it('needs exactly one of the three', () => {
		expect(validateJoinGroup({}).errors).toEqual({ '': 'chooseParticipant' });
		expect(validateJoinGroup({ participantId: 'a', newParticipantName: 'Dana' }).errors).toEqual({
			'': 'chooseParticipant'
		});
		expect(validateJoinGroup({ participantId: 'a', noParticipant: true }).errors).toEqual({
			'': 'chooseParticipant'
		});
	});
});

describe('parity with joinGroupSchema', () => {
	it.each([
		{},
		{ participantId: 'abc' },
		{ participantId: '' },
		{ participantId: 'x'.repeat(16) },
		{ participantId: 5 },
		{ participantId: null },
		{ newParticipantName: 'D' },
		{ newParticipantName: '🦄' },
		{ newParticipantName: '🦄'.repeat(50) },
		{ newParticipantName: 'x'.repeat(51) },
		{ newParticipantName: 7 },
		{ participantId: '', newParticipantName: 'D' },
		{ participantId: 'abc', newParticipantName: 'Dana' },
		{ participantId: 3, newParticipantName: 'Dana' },
		{ noParticipant: true },
		{ noParticipant: false },
		{ noParticipant: 'yes' },
		{ noParticipant: null },
		{ noParticipant: true, newParticipantName: 'Dana' },
		{ noParticipant: false, newParticipantName: 'Dana' },
		null,
		'x'
	])('%j', (body) => {
		expect(validateJoinGroup(body).errors).toEqual(zodErrors(body));
	});

	it('agrees on generated input', () => {
		const text = fc.oneof(
			fc.string({ maxLength: 20 }),
			fc.constantFrom('', ' ', 'D', 'Da', '🦄', '🦄🦄', 'x'.repeat(15), 'x'.repeat(16)),
			fc.string({ unit: fc.constantFrom('a', ' ', '🦄'), minLength: 48, maxLength: 52 })
		);
		const value = fc.oneof(text, fc.constant(null), fc.integer(), fc.constant(undefined));
		const flag = fc.oneof(fc.boolean(), fc.constant(null), fc.constant(undefined), fc.integer());
		const body = fc.record(
			{ participantId: value, newParticipantName: value, noParticipant: flag },
			{ requiredKeys: [] }
		);
		fc.assert(
			fc.property(body, (b) => {
				expect(validateJoinGroup(b).errors).toEqual(zodErrors(b));
			}),
			{ numRuns: 2000 }
		);
	});
});
