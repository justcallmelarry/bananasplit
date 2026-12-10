import { PARTICIPANT_NAME, RECORD_ID_MAX, textLength } from '../rules.js';
import type { FieldErrors, Validated } from './group-input.js';

export type JoinGroupInput =
	| { participantId: string; newParticipantName: null }
	| { participantId: null; newParticipantName: string };

/** The server's copy of `joinGroupSchema` (#lib/schemas.ts); a parity test keeps them in step. */
export function validateJoinGroup(body: unknown): Validated<JoinGroupInput> {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		return { value: null, errors: { '': 'invalid' } };
	}
	const { participantId, newParticipantName } = body as Record<string, unknown>;
	const errors: FieldErrors = {};
	let typeError = false;

	if (participantId !== undefined) {
		if (typeof participantId !== 'string') typeError = true;
		if (
			typeof participantId !== 'string' ||
			participantId.length < 1 ||
			participantId.length > RECORD_ID_MAX
		) {
			errors.participantId = 'invalid';
		}
	}

	let name = '';
	if (newParticipantName !== undefined) {
		if (typeof newParticipantName !== 'string') {
			typeError = true;
			errors.newParticipantName = 'invalid';
		} else {
			name = newParticipantName.trim();
			if (textLength(name) < PARTICIPANT_NAME.min) errors.newParticipantName = 'min2';
			else if (textLength(name) > PARTICIPANT_NAME.max) errors.newParticipantName = 'max50';
		}
	}

	// Like zod's object refine: skipped only when a field has the wrong type.
	if (!typeError && (participantId === undefined) === (newParticipantName === undefined)) {
		errors[''] = 'chooseParticipant';
	}

	if (Object.keys(errors).length) return { value: null, errors };
	return participantId !== undefined
		? { value: { participantId: participantId as string, newParticipantName: null }, errors: null }
		: { value: { participantId: null, newParticipantName: name }, errors: null };
}
