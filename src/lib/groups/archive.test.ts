import { describe, expect, it } from 'vitest';
import { hasUnsettled } from './archive.js';

describe('hasUnsettled', () => {
	it('is true when anyone is owed or owes something', () => {
		expect(hasUnsettled([0, 150, -150])).toBe(true);
		expect(hasUnsettled([-1])).toBe(true);
	});

	it('is false when everyone is settled, or there is no one', () => {
		expect(hasUnsettled([0, 0])).toBe(false);
		expect(hasUnsettled([])).toBe(false);
	});
});
