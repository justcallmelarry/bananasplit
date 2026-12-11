import { describe, expect, it } from 'vitest';
import { canRestore, deletionDay, deletionTime, plannedDeletionDay } from './deletion.js';

describe('deletion dates', () => {
	const at = '2026-12-31 08:30:00.000Z';

	it('reads a PocketBase date and keeps its UTC day', () => {
		expect(deletionTime(at)).toBe(Date.UTC(2026, 11, 31, 8, 30));
		expect(deletionDay(at)).toBe('2026-12-31');
	});

	it('can be restored only before the date', () => {
		const date = Date.UTC(2026, 11, 31, 8, 30);
		expect(canRestore(at, date - 1)).toBe(true);
		expect(canRestore(at, date)).toBe(false);
		expect(canRestore(at, date + 1)).toBe(false);
		expect(canRestore('', 0)).toBe(false);
	});

	it('plans the day after the grace period', () => {
		const now = Date.UTC(2026, 0, 31, 23, 0);
		expect(plannedDeletionDay(30, now)).toBe('2026-03-02');
		expect(plannedDeletionDay(1, now)).toBe('2026-02-01');
	});
});
