import { describe, expect, it } from 'vitest';
import { StorageHealth } from './storage-health.svelte.js';

const quota = () => Object.assign(new Error('full'), { name: 'QuotaExceededError' });

describe('StorageHealth.warning', () => {
	it('says nothing while there is room', () => {
		const health = new StorageHealth(undefined);
		health.usage = 10;
		health.quota = 100;
		expect(health.warning).toBeNull();
	});

	it('warns when 80% of the quota is used', () => {
		const health = new StorageHealth(undefined);
		health.quota = 100;
		health.usage = 79;
		expect(health.warning).toBeNull();
		health.usage = 80;
		expect(health.warning).toBe('near');
	});

	it('reports a write that ran out of room until a write goes through again', () => {
		const health = new StorageHealth(undefined);
		expect(health.noteWriteError(quota())).toBe(true);
		expect(health.warning).toBe('full');
		health.noteWriteOk();
		expect(health.warning).toBeNull();
	});

	it('ignores write errors that are not about room', () => {
		const health = new StorageHealth(undefined);
		expect(health.noteWriteError(new Error('boom'))).toBe(false);
		expect(health.warning).toBeNull();
	});

	it('puts a change that was not saved before everything else, until one is', () => {
		const health = new StorageHealth(undefined);
		health.noteQueueFailure(quota());
		expect(health.warning).toBe('unsaved');
		health.noteQueued();
		expect(health.warning).toBe('full');
	});

	it('flags an unsaved change even when the cause is not the quota', () => {
		const health = new StorageHealth(undefined);
		expect(health.noteQueueFailure(new Error('closed'))).toBe(false);
		expect(health.warning).toBe('unsaved');
	});
});
