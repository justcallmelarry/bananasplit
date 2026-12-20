import { describe, expect, it } from 'vitest';
import { closePrompt, promptClosed, reopenPrompt } from './participant-prompt.svelte.js';

function memoryStorage() {
	const items = new Map<string, string>();
	return {
		getItem: (k: string) => items.get(k) ?? null,
		setItem: (k: string, v: string) => void items.set(k, v),
		removeItem: (k: string) => void items.delete(k)
	};
}

describe('participant prompt', () => {
	it('stays closed per user and group once closed, until reopened', () => {
		const storage = memoryStorage();
		expect(promptClosed('u1', 'g1', storage)).toBe(false);
		closePrompt('u1', 'g1', storage);
		expect(promptClosed('u1', 'g1', storage)).toBe(true);
		expect(promptClosed('u1', 'g2', storage)).toBe(false);
		expect(promptClosed('u2', 'g1', storage)).toBe(false);
		reopenPrompt('u1', 'g1', storage);
		expect(promptClosed('u1', 'g1', storage)).toBe(false);
	});

	it('treats a storage that throws as never closed', () => {
		const broken = {
			getItem: () => {
				throw new Error('denied');
			},
			setItem: () => {
				throw new Error('denied');
			},
			removeItem: () => {
				throw new Error('denied');
			}
		};
		expect(() => closePrompt('u', 'g', broken)).not.toThrow();
		expect(promptClosed('u', 'g', broken)).toBe(false);
		expect(() => reopenPrompt('u', 'g', broken)).not.toThrow();
	});
});
