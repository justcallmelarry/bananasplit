import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fieldErrors } from '../form-errors.js';
import { groupDetailsSchema, groupFormSchema, participantNameSchema } from '../schemas.js';
import {
	validateCreateGroup,
	validateParticipantName,
	validateUpdateGroup,
	type FieldErrors
} from './group-input.js';

function zodErrors(body: unknown): FieldErrors | null {
	const result = groupFormSchema.safeParse(body);
	return result.success ? null : fieldErrors(result.error);
}

const serverErrors = (body: unknown) => validateCreateGroup(body).errors;

const valid = {
	name: 'Lisbon trip',
	information: 'Flights booked',
	currency: '€',
	currencyCode: 'EUR',
	participants: [{ name: 'Alice' }, { name: 'Bob' }]
};

describe('validateCreateGroup', () => {
	it('accepts a valid group, trimming names and defaulting optional fields', () => {
		expect(
			validateCreateGroup({
				name: '  Trip ',
				currency: ' kr ',
				participants: [{ name: ' Alice ' }],
				me: 0
			})
		).toEqual({
			value: {
				name: 'Trip',
				information: '',
				currency: 'kr',
				currencyCode: '',
				participants: [{ name: 'Alice' }],
				me: 0
			},
			errors: null
		});
	});

	it.each([
		[{ me: -1 }, 'invalid'],
		[{ me: 2 }, 'invalid'],
		[{ me: 0.5 }, 'invalid'],
		[{ me: '0' }, 'invalid']
	])('rejects me %j', (overrides, key) => {
		expect(serverErrors({ ...valid, ...overrides })).toEqual({ me: key });
	});

	it('treats a missing or null me as "create one from my name"', () => {
		expect(validateCreateGroup({ ...valid }).value?.me).toBeNull();
		expect(validateCreateGroup({ ...valid, me: null }).value?.me).toBeNull();
	});

	it('leaves me alone when the participant list itself is wrong', () => {
		expect(serverErrors({ ...valid, participants: [], me: 0 })).toEqual({ participants: 'min1' });
		expect(serverErrors({ ...valid, participants: 'x', me: 3 })).toEqual({
			participants: 'invalid'
		});
		expect(serverErrors({ ...valid, participants: [null, { name: 'Al' }], me: 1 })).toEqual({
			'participants.0': 'invalid'
		});
	});

	it('rejects a non-object body', () => {
		for (const body of [null, 'x', 3, []]) expect(serverErrors(body)).toEqual({ '': 'invalid' });
	});
});

describe('parity with groupFormSchema', () => {
	const many = (n: number, prefix = 'P') =>
		Array.from({ length: n }, (_, i) => ({ name: `${prefix}${i}` }));

	it.each([
		['valid', valid],
		['short name', { ...valid, name: 'x' }],
		['long name', { ...valid, name: 'x'.repeat(51) }],
		['emoji name at the limit', { ...valid, name: '🦄'.repeat(50) }],
		['emoji name too long', { ...valid, name: '🦄'.repeat(51) }],
		['one-emoji participant', { ...valid, participants: [{ name: '🦄' }] }],
		['blank currency', { ...valid, currency: '   ' }],
		['long currency', { ...valid, currency: 'kronor' }],
		['lowercase code', { ...valid, currencyCode: 'eur' }],
		['empty code', { ...valid, currencyCode: '' }],
		['null code', { ...valid, currencyCode: null }],
		['numeric code', { ...valid, currencyCode: 7 }],
		['long information', { ...valid, information: 'x'.repeat(10_001) }],
		['null information', { ...valid, information: null }],
		['no participants', { ...valid, participants: [] }],
		['100 participants', { ...valid, participants: many(100) }],
		['101 participants', { ...valid, participants: many(101) }],
		['101 with a duplicate', { ...valid, participants: [...many(100), { name: 'p1' }] }],
		[
			'duplicates',
			{ ...valid, participants: [{ name: 'Bob' }, { name: ' bob' }, { name: 'BOB' }] }
		],
		['duplicate and short', { ...valid, participants: [{ name: 'A' }, { name: 'a' }] }],
		[
			'ids',
			{ ...valid, participants: [{ id: 'abcdefghij12345', name: 'Alice' }, { name: 'Bob' }] }
		],
		['empty id', { ...valid, participants: [{ id: '', name: 'Alice' }, { name: 'Bob' }] }],
		['long id', { ...valid, participants: [{ id: 'x'.repeat(16), name: 'Alice' }] }],
		['numeric id', { ...valid, participants: [{ id: 3, name: 'Alice' }] }],
		['null id', { ...valid, participants: [{ id: null, name: 'Alice' }] }],
		[
			'empty id and a duplicate',
			{ ...valid, participants: [{ id: '', name: 'Alice' }, { name: 'alice' }] }
		],
		[
			'numeric id and a duplicate',
			{ ...valid, participants: [{ id: 3, name: 'Alice' }, { name: 'alice' }] }
		],
		['bad element types', { ...valid, participants: [null, { name: 3 }, {}, { name: 'Al' }] }],
		['type garbage', { name: null, currency: 5, currencyCode: 7, participants: 'x' }],
		['empty object', {}]
	])('%s', (_, body) => {
		expect(serverErrors(body)).toEqual(zodErrors(body));
	});

	it('agrees on generated input', () => {
		const text = fc.oneof(
			fc.string({ maxLength: 60 }),
			fc.constantFrom(
				'',
				' ',
				'A',
				'Al',
				'al',
				' AL ',
				'🦄',
				'🦄🦄',
				'x'.repeat(50),
				'x'.repeat(51)
			),
			fc.string({ unit: fc.constantFrom('a', 'A', ' ', '🦄', 'é', 'É'), maxLength: 52 })
		);
		const anything = fc.oneof(fc.constant(undefined), fc.constant(null), fc.integer(), text);
		const id = fc.oneof(
			fc.constantFrom('', 'abcdefghij12345', 'x'.repeat(16), 'a'),
			fc.integer(),
			fc.constant(null)
		);
		const participant = fc.oneof(
			{ weight: 8, arbitrary: fc.record({ name: text }) },
			{ weight: 2, arbitrary: fc.record({ name: text, id }, { requiredKeys: ['name'] }) },
			{ weight: 1, arbitrary: fc.record({ name: anything }, { requiredKeys: [] }) },
			{ weight: 1, arbitrary: anything }
		);
		const body = fc.record(
			{
				name: fc.oneof({ weight: 4, arbitrary: text }, { weight: 1, arbitrary: anything }),
				information: fc.oneof(text, anything),
				currency: fc.oneof({ weight: 4, arbitrary: text }, { weight: 1, arbitrary: anything }),
				currencyCode: fc.oneof(
					fc.constantFrom('', 'EUR', 'eur', 'EU', 'EURO', 'ÉUR'),
					fc.stringMatching(/^[A-Z]{3}$/),
					anything
				),
				participants: fc.oneof(
					{ weight: 6, arbitrary: fc.array(participant, { maxLength: 6 }) },
					{ weight: 1, arbitrary: fc.array(participant, { minLength: 99, maxLength: 102 }) },
					{ weight: 1, arbitrary: anything }
				)
			},
			{ requiredKeys: [] }
		);
		fc.assert(
			fc.property(body, (b) => {
				expect(serverErrors(b)).toEqual(zodErrors(b));
			}),
			{ numRuns: 2000 }
		);
	});
});

describe('validateUpdateGroup', () => {
	it('keeps the group fields, trims them, and ignores participants and `me`', () => {
		const result = validateUpdateGroup({
			...valid,
			name: ' Trip ',
			me: 5,
			participants: 'not even a list'
		});
		expect(result).toEqual({
			value: {
				name: 'Trip',
				information: 'Flights booked',
				currency: '€',
				currencyCode: 'EUR'
			},
			errors: null
		});
	});

	it('works without any participants in the body', () => {
		const { participants: _participants, ...body } = valid;
		expect(validateUpdateGroup(body).errors).toBeNull();
	});

	it('reports the same errors as group creation for the shared fields', () => {
		const bad = { ...valid, name: 'x', currency: '', currencyCode: 'euro' };
		expect(validateUpdateGroup(bad).errors).toEqual(validateCreateGroup(bad).errors);
	});

	it('agrees with groupDetailsSchema', () => {
		const cases = [
			valid,
			{ ...valid, name: '' },
			{ ...valid, information: 'x'.repeat(10001) },
			{ ...valid, currency: 'toolong' },
			{ ...valid, currencyCode: 'EU' },
			{ ...valid, name: 7 },
			'nope'
		];
		for (const body of cases) {
			const zod = groupDetailsSchema.safeParse(body);
			const server = validateUpdateGroup(body);
			expect(server.errors === null, JSON.stringify(body)).toBe(zod.success);
			if (!zod.success) expect(server.errors).toEqual(fieldErrors(zod.error));
		}
	});
});

describe('validateParticipantName', () => {
	it('trims the name', () => {
		expect(validateParticipantName({ name: '  Ann ' })).toEqual({
			value: { name: 'Ann' },
			errors: null
		});
	});

	it('agrees with participantNameSchema', () => {
		for (const body of [
			{ name: 'Ann' },
			{ name: 'A' },
			{ name: 'x'.repeat(51) },
			{ name: 3 },
			{},
			'x'
		]) {
			const zod = participantNameSchema.safeParse(body);
			const server = validateParticipantName(body);
			expect(server.errors === null, JSON.stringify(body)).toBe(zod.success);
			if (!zod.success && typeof body === 'object') {
				expect(Object.values(server.errors ?? {})).toEqual(Object.values(fieldErrors(zod.error)));
			}
		}
	});
});

describe('validateCreateGroup ids', () => {
	it('creation ignores ids', () => {
		expect(
			validateCreateGroup({ ...valid, participants: [{ id: 'abcdefghij12345', name: 'Alice' }] })
				.value?.participants
		).toEqual([{ name: 'Alice' }]);
	});
});
