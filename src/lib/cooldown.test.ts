import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Cooldown } from './cooldown.svelte.js';

class MemoryStorage {
	data = new Map<string, string>();
	getItem = (key: string) => this.data.get(key) ?? null;
	setItem = (key: string, value: string) => void this.data.set(key, value);
	removeItem = (key: string) => void this.data.delete(key);
}

describe('Cooldown', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('counts down after start and ends inactive', () => {
		const storage = new MemoryStorage() as unknown as Storage;
		const cooldown = new Cooldown('a', 60, storage, () => Date.now());
		expect(cooldown.active).toBe(false);
		cooldown.start();
		expect(cooldown.remaining).toBe(60);
		vi.advanceTimersByTime(59_000);
		expect(cooldown.remaining).toBe(1);
		vi.advanceTimersByTime(1_000);
		expect(cooldown.active).toBe(false);
	});

	it('resumes from storage, so a reload does not reset it', () => {
		const storage = new MemoryStorage() as unknown as Storage;
		new Cooldown('b', 60, storage, () => Date.now()).start();
		vi.advanceTimersByTime(20_000);
		const reloaded = new Cooldown('b', 60, storage, () => Date.now());
		expect(reloaded.remaining).toBe(40);
		reloaded.stop();
	});

	it('keeps separate keys apart', () => {
		const storage = new MemoryStorage() as unknown as Storage;
		new Cooldown('c', 60, storage, () => Date.now()).start();
		expect(new Cooldown('d', 60, storage, () => Date.now()).active).toBe(false);
	});
});
