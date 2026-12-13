import { describe, expect, it } from 'vitest';
import { addExpenseTarget, lastGroup, rememberGroup } from './last-group.js';

const memory = () => {
	const data = new Map<string, string>();
	return {
		getItem: (k: string) => data.get(k) ?? null,
		setItem: (k: string, v: string) => void data.set(k, v)
	};
};

describe('last group', () => {
	it('remembers the group per person', () => {
		const storage = memory();
		rememberGroup('u1', 'g1abc', storage);
		rememberGroup('u2', 'g2def', storage);
		expect(lastGroup('u1', storage)).toBe('g1abc');
		expect(lastGroup('u2', storage)).toBe('g2def');
		expect(lastGroup('u3', storage)).toBeNull();
	});

	it('refuses a stored value that is not an id', () => {
		const storage = memory();
		rememberGroup('u1', '../evil?x=1', storage);
		expect(lastGroup('u1', storage)).toBeNull();
	});

	it('survives storage that throws', () => {
		const broken = {
			getItem: () => {
				throw new Error('denied');
			},
			setItem: () => {
				throw new Error('full');
			}
		};
		expect(() => rememberGroup('u1', 'g1', broken)).not.toThrow();
		expect(lastGroup('u1', broken)).toBeNull();
	});

	it('sends the shortcut to the last group, else the group list', () => {
		const storage = memory();
		expect(addExpenseTarget('u1', storage)).toBe('/groups');
		rememberGroup('u1', 'g1abc', storage);
		expect(addExpenseTarget('u1', storage)).toBe('/groups/g1abc/expenses/create');
		expect(addExpenseTarget(undefined, storage)).toBe('/groups');
	});
});
