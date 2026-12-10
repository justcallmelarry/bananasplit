import { describe, expect, it } from 'vitest';
import { newRecordId, RECORD_ID_PATTERN } from './records.js';

describe('newRecordId', () => {
	it('is 15 lowercase letters and digits', () => {
		for (let i = 0; i < 200; i++) expect(newRecordId()).toMatch(RECORD_ID_PATTERN);
	});

	it('does not repeat', () => {
		expect(new Set(Array.from({ length: 2000 }, () => newRecordId())).size).toBe(2000);
	});

	it('redraws bytes that would favour some characters', () => {
		const draws = [
			Uint8Array.from({ length: 15 }, () => 255),
			Uint8Array.from({ length: 15 }, (_, i) => i)
		];
		const id = newRecordId(() => draws.shift()!);
		expect(id).toBe('abcdefghijklmno');
	});

	it('uses every character of the alphabet eventually', () => {
		const seen = new Set<string>();
		for (let i = 0; i < 400; i++) for (const c of newRecordId()) seen.add(c);
		expect(seen.size).toBe(36);
	});
});
