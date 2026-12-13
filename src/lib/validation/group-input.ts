import {
	CURRENCY_CODE_PATTERN,
	GROUP_CURRENCY,
	GROUP_INFORMATION_MAX,
	GROUP_NAME,
	GROUP_PARTICIPANTS,
	PARTICIPANT_NAME,
	RECORD_ID_MAX,
	textLength
} from '../rules.js';

/**
 * Field path (dot-joined like zod issue paths, e.g. `participants.2.name`) to an i18n key.
 * `invalid` is a wrong type, where zod says "Invalid input".
 */
export type FieldErrors = Record<string, string>;

export type CreateGroupInput = {
	name: string;
	information: string;
	currency: string;
	/** ISO code, or '' for a custom currency. */
	currencyCode: string;
	participants: { name: string }[];
	/** Index of the creator's participant; null creates one from the user's name. */
	me: number | null;
};

/** What a group edit sends: the group's own fields. Participants have their own requests. */
export type UpdateGroupInput = Omit<CreateGroupInput, 'me' | 'participants'>;

export type Validated<T> = { value: T; errors: null } | { value: null; errors: FieldErrors };

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function limitedText(
	errors: FieldErrors,
	path: string,
	value: unknown,
	{ min, max }: { min: number; max: number },
	keys: { min: string; max: string }
): string {
	if (typeof value !== 'string') {
		errors[path] = 'invalid';
		return '';
	}
	const text = value.trim();
	if (textLength(text) < min) errors[path] = keys.min;
	else if (textLength(text) > max) errors[path] = keys.max;
	return text;
}

type GroupBody = Omit<UpdateGroupInput, 'participants'> & {
	participants: { id?: string; name: string }[];
	me: number | null;
};

/**
 * The server's copy of `groupFormSchema` (#lib/schemas.ts), without zod so it runs in the
 * PocketBase hooks. Same limits, keys and paths; a parity test keeps them in step. `withMe` also
 * checks the creator's index (`me`), which only group creation has.
 */
function validateGroupBody(body: unknown, withMe: boolean): Validated<GroupBody> {
	if (!isObject(body)) return { value: null, errors: { '': 'invalid' } };
	const errors: FieldErrors = {};
	// An id of the right type but the wrong length fails a check; zod still runs the duplicate
	// refinement after that, unlike after a wrong type.
	const lengthOnly = new Set<string>();

	const name = limitedText(errors, 'name', body.name, GROUP_NAME, { min: 'min2', max: 'max50' });

	let information = '';
	if (body.information !== undefined) {
		if (typeof body.information !== 'string') errors.information = 'invalid';
		else if (textLength(body.information) > GROUP_INFORMATION_MAX) errors.information = 'max10000';
		else information = body.information;
	}

	const currency = limitedText(errors, 'currency', body.currency, GROUP_CURRENCY, {
		min: 'min1',
		max: 'max5'
	});

	let currencyCode = '';
	if (body.currencyCode !== undefined && body.currencyCode !== null && body.currencyCode !== '') {
		if (typeof body.currencyCode !== 'string') errors.currencyCode = 'invalid';
		else if (!CURRENCY_CODE_PATTERN.test(body.currencyCode)) errors.currencyCode = 'currencyCode';
		else currencyCode = body.currencyCode;
	}

	const participants: { id?: string; name: string }[] = [];
	let participantsChecked = false;
	if (!Array.isArray(body.participants)) {
		errors.participants = 'invalid';
	} else if (body.participants.length < GROUP_PARTICIPANTS.min) {
		errors.participants = 'min1';
	} else if (body.participants.length > GROUP_PARTICIPANTS.max) {
		errors.participants = 'max100';
	} else {
		participantsChecked = true;
		body.participants.forEach((item: unknown, i: number) => {
			if (!isObject(item)) {
				errors[`participants.${i}`] = 'invalid';
				return;
			}
			const participantName = limitedText(
				errors,
				`participants.${i}.name`,
				item.name,
				PARTICIPANT_NAME,
				{ min: 'min2', max: 'max50' }
			);
			const participant: { id?: string; name: string } = { name: participantName };
			if (item.id !== undefined) {
				const path = `participants.${i}.id`;
				if (typeof item.id !== 'string') {
					errors[path] = 'invalid';
				} else {
					if (item.id.length < 1 || item.id.length > RECORD_ID_MAX) {
						errors[path] = 'invalid';
						lengthOnly.add(path);
					}
					participant.id = item.id;
				}
			}
			participants.push(participant);
		});
	}

	// zod runs the schema's duplicate check only when nothing in the body has the wrong type; the
	// length errors above don't stop it. Case-insensitive, like the participants (group, name)
	// unique index, and an entry keeps its first error.
	const wrongType = Object.entries(errors).some(
		([path, key]) => key === 'invalid' && !lengthOnly.has(path)
	);
	if (participantsChecked && !wrongType) {
		const seen = new Set<string>();
		participants.forEach(({ name: participantName }, i) => {
			const key = participantName.toLowerCase();
			if (seen.has(key)) errors[`participants.${i}.name`] ??= 'duplicateParticipantName';
			seen.add(key);
		});
	}

	// The range is only checked against a usable list; a bad list already has its own error.
	let me: number | null = null;
	if (withMe && body.me !== undefined && body.me !== null) {
		const isIndex = typeof body.me === 'number' && Number.isInteger(body.me) && body.me >= 0;
		if (!isIndex) errors.me = 'invalid';
		else if (
			participantsChecked &&
			(body.me as number) >= (body.participants as unknown[]).length
		) {
			errors.me = 'invalid';
		} else me = body.me as number;
	}

	if (Object.keys(errors).length) return { value: null, errors };
	return { value: { name, information, currency, currencyCode, participants, me }, errors: null };
}

export function validateCreateGroup(body: unknown): Validated<CreateGroupInput> {
	const { value, errors } = validateGroupBody(body, true);
	if (errors) return { value: null, errors };
	return {
		value: { ...value, participants: value.participants.map(({ name }) => ({ name })) },
		errors: null
	};
}

/**
 * The edit of an existing group: the fields group creation has, minus the participants. The
 * shared fields are checked by the same code, with a stand-in list that always passes.
 */
export function validateUpdateGroup(body: unknown): Validated<UpdateGroupInput> {
	const withList = isObject(body) ? { ...body, participants: [{ name: 'Ok' }] } : body;
	const { value, errors } = validateGroupBody(withList, false);
	if (errors) return { value: null, errors };
	const { me: _me, participants: _participants, ...rest } = value;
	return { value: rest, errors: null };
}

/** One participant's name, for adding or renaming one. Duplicates are for the route to check. */
export function validateParticipantName(body: unknown): Validated<{ name: string }> {
	if (!isObject(body)) return { value: null, errors: { '': 'invalid' } };
	const errors: FieldErrors = {};
	const name = limitedText(errors, 'name', body.name, PARTICIPANT_NAME, {
		min: 'min2',
		max: 'max50'
	});
	if (Object.keys(errors).length) return { value: null, errors };
	return { value: { name }, errors: null };
}
